import type { ApiClient } from './client'
import { ApiError } from './errors'
export interface HistoryPoint { timestamp:number; rx:number; tx:number }
export interface TrafficHistory { points:HistoryPoint[]; available:boolean; reason:string }
export interface HostAccounting { key:string; mac:string; ips:string[]; rx:number; tx:number; connections:number }
export interface HostAccountingResult { available:boolean; reason:string; rows:HostAccounting[]; omitted:number }
const number=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const add=(a:number,b:number)=>{const v=a+b;if(!Number.isSafeInteger(v))throw new ApiError('invalid','计量数据超出安全数值范围');return v}
export const accountingReason=(reason:string)=>({
  'vnstat-not-installed':'未安装 vnStat 历史流量服务',
  'nlbwmon-not-installed':'未安装 nlbwmon 终端计量服务',
  'empty-or-too-large':'服务无可用记录，未运行或数据超过读取上限',
  'invalid-data':'计量数据格式不受支持',
  'invalid-arguments':'接口或周期无效',
  'query-failed':'计量服务查询失败',
}[reason]??'当前接口暂无计量记录')
export function parseHistory(raw:unknown,device:string,period:'hour'|'day'):TrafficHistory{
  const res=object(raw)
  const unavailable=(reason:string)=>({available:false,points:[],reason})
  if(res?.available!==true)return unavailable(String(res?.reason??'invalid-data'))
  const data=object(res.data)
  if(!data||!Array.isArray(data.interfaces))return unavailable('invalid-data')
  const matches=data.interfaces.map(object).filter(i=>i?.name===device)
  if(matches.length!==1)return unavailable('invalid-data')
  const points=object(matches[0]?.traffic)?.[period]
  const limit=period==='hour'?24:7
  if(!Array.isArray(points)||points.length>limit)return unavailable('invalid-data')
  const parsed:HistoryPoint[]=[]
  for(const p of points){
    const row=object(p)
    if(!row||!number(row.timestamp)||row.timestamp===0||row.timestamp>253402300799||!number(row.rx)||!number(row.tx))return unavailable('invalid-data')
    parsed.push({timestamp:row.timestamp*1000,rx:row.rx,tx:row.tx})
  }
  if(new Set(parsed.map(p=>p.timestamp)).size!==parsed.length)return unavailable('invalid-data')
  parsed.sort((a,b)=>a.timestamp-b.timestamp)
  // Ensure sums remain exactly representable; no rounded cumulative counters.
  parsed.reduce((n,p)=>add(n,p.rx),0);parsed.reduce((n,p)=>add(n,p.tx),0)
  return {available:parsed.length>0,points:parsed,reason:parsed.length?'':'empty-or-too-large'}
}
export function parseHostAccounting(raw:unknown):HostAccountingResult{
  const res=object(raw)
  const unavailable=(reason:string)=>({available:false,reason,rows:[],omitted:0})
  if(res?.available!==true)return unavailable(String(res?.reason??'invalid-data'))
  const d=object(res.data)
  if(!d||!Array.isArray(d.columns)||!Array.isArray(d.data)||d.data.length>10000)return unavailable('invalid-data')
  const required=['mac','ip','rx_bytes','tx_bytes','conns']
  const idx=required.map(k=>(d.columns as unknown[]).indexOf(k))
  if(idx.some(i=>i<0)||new Set(d.columns).size!==d.columns.length)return unavailable('invalid-data')
  const byKey=new Map<string,HostAccounting>()
  let omitted=0
  for(const r of d.data){
    if(!Array.isArray(r)||r.length!==d.columns.length)return unavailable('invalid-data')
    const [macRaw,ip,rx,tx,conns]=idx.map(i=>r[i])
    if(!number(rx)||!number(tx)||!number(conns))return unavailable('invalid-data')
    const mac=typeof macRaw==='string'?macRaw.toUpperCase():''
    const hasMac=/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)&&mac!=='00:00:00:00:00:00'
    const hasIp=typeof ip==='string'&&/^[0-9a-fA-F:.]{1,45}$/.test(ip)
    if(!hasMac&&!hasIp){omitted++;continue}
    const key=hasMac?mac:String(ip)
    const row=byKey.get(key)??{key,mac:hasMac?mac:'',ips:[],rx:0,tx:0,connections:0}
    if(hasIp&&!row.ips.includes(String(ip)))row.ips.push(String(ip))
    row.rx=add(row.rx,rx);row.tx=add(row.tx,tx);row.connections=add(row.connections,conns)
    add(row.rx,row.tx)
    byKey.set(key,row)
  }
  const rows=[...byKey.values()].sort((a,b)=>b.rx+b.tx-a.rx-a.tx)
  return {available:true,reason:'',rows,omitted}
}
export function createAccountingApi(client:ApiClient){
  return {
    async history(device:string,period:'hour'|'day',signal?:AbortSignal){
      if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,14}$/.test(device))throw new ApiError('invalid','无效接口')
      return parseHistory(await client.callRead('mywrt','traffic_history',{device,period},{signal,timeout:12000}),device,period)
    },
    async hosts(signal?:AbortSignal){
      return parseHostAccounting(await client.callRead('mywrt','host_accounting',{},{signal,timeout:12000}))
    },
  }
}
