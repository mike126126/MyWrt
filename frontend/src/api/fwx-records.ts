import type {ApiClient} from './client'
import {ApiError} from './errors'
import {nativeFwxData} from './fwx-native'
import {validFwxMac} from './fwx-control'
import {parseLeaseCandidates} from './reservations'
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const str=(v:unknown)=>typeof v==='string'&&v.length<=256?v:''
const num=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null
const flag=(v:unknown)=>v===1||v===true?true:v===0||v===false?false:null
const rows=(d:Record<string,unknown>|null,key:string,limit:number)=>{
  const a=d?.[key]
  if(!Array.isArray(a)||a.length>limit||a.some(v=>!obj(v)))throw new ApiError('invalid','FWX 返回非标准或过大列表')
  return a as Record<string,unknown>[]
}
export function projectCategory(raw:unknown){
  const d=nativeFwxData(raw)
  // Upstream supplies zero placeholders when no observations exist; never
  // represent them as observed category distribution or byte totals.
  return rows(d,'types',100).map(v=>({id:num(v.app_type),name:str(v.name),seconds:num(v.total_time)})).filter(v=>v.id!==null&&v.seconds!==null&&v.seconds>0)
}
export function projectVisits(raw:unknown){
  const d=nativeFwxData(raw),page=num(d?.page),total=num(d?.total_num),pages=num(d?.total_page)
  if(page===null||page<1||total===null||pages===null||pages<1||page>pages)throw new ApiError('invalid','访问记录分页无效')
  return {page,total,pages,rows:rows(d,'list',50).map(v=>({mac:str(v.mac),name:str(v.nickname)||str(v.hostname),app:str(v.appname),appId:num(v.appid),action:num(v.latest_action),start:num(v.first_time),end:num(v.latest_time),seconds:num(v.total_time)}))}
}
export function projectHistory(raw:unknown,mac:string){
  const d=nativeFwxData(raw)
  if(str(d?.mac).toUpperCase()!==mac.toUpperCase())throw new ApiError('invalid','设备响应不匹配')
  const r=rows(d,'records',4096)
  return {total:r.length,rows:r.slice(0,200).map(v=>({type:num(v.type),time:num(v.timestamp),duration:num(v.duration),label:str(v.time_str)}))}
}
export function projectCustom(raw:unknown){
  return rows(nativeFwxData(raw),'app_list',4096).map(v=>({id:num(v.appid),category:num(v.class_id),name:str(v.name),features:Array.isArray(v.features)?v.features.length:null})).slice(0,500)
}
export function createFwxRecordsApi(client:ApiClient){
  const request=(api:string,data:Record<string,unknown>,signal?:AbortSignal)=>client.callRead('fwx','common',{api,data},{signal,timeout:15000})
  return {
    async category(period:'daily'|'hourly',signal?:AbortSignal){
      if(!['daily','hourly'].includes(period))throw new ApiError('invalid','统计周期无效')
      return projectCategory(await request('get_global_app_type_stats',{type:period,limit:50},signal))
    },
    async visits(historical:boolean,page:number,signal?:AbortSignal){
      if(typeof historical!=='boolean'||!Number.isInteger(page)||page<1||page>10000)throw new ApiError('invalid','访问记录分页无效')
      const now=Math.floor(Date.now()/1000)
      return projectVisits(await request(historical?'get_app_history_records':'get_active_app_records',{page,page_size:50,...(historical?{start_time:now-7*86400,end_time:now}:{})},signal))
    },
    async candidates(){return parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))},
    async history(mac:string,signal?:AbortSignal){
      if(!validFwxMac(mac.toUpperCase()))throw new ApiError('invalid','MAC 无效')
      return projectHistory(await request('get_online_offline_records',{mac:mac.toUpperCase()},signal),mac)
    },
    async classes(signal?:AbortSignal){
      return rows(nativeFwxData(await request('get_custom_feature_class_list',{},signal)),'class_list',256).map(v=>({id:num(v.class_id),name:str(v.class_name)}))
    },
    async feature(signal?:AbortSignal){
      const d=nativeFwxData(await request('get_feature_info',{},signal))
      if(!d)throw new ApiError('invalid','特征库状态为空')
      return {loaded:flag(d.loaded),factory:flag(d.is_factory),version:str(d.version),format:str(d.format),count:num(d.app_count)}
    },
    async custom(signal?:AbortSignal){return projectCustom(await request('get_custom_feature',{},signal))}
  }
}
