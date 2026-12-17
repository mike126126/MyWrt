import type {ApiClient} from './client'
import {ApiError} from './errors'
import {noChanges,type UciTransaction} from './uci-transaction'
import {validFwxMac} from './fwx-control'
import {parseLeaseCandidates} from './reservations'
export type WhiteMode='macwhite'|'appwhite'|'recordwhite'
const methods={macwhite:['get_mac_filter_whitelist','add_mac_filter_whitelist','del_mac_filter_whitelist','macfilter_whitelist'],appwhite:['get_appfilter_whitelist','add_appfilter_whitelist','del_appfilter_whitelist','appfilter_whitelist'],recordwhite:['get_record_whitelist','add_record_whitelist','del_record_whitelist','fwx_record']} as const
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const bad=(msg:string):never=>{throw new ApiError('invalid',msg)}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
export function nativeFwxData(raw:unknown){
  const v=obj(raw)
  if(v?.code!==2000)throw new ApiError('unsupported','FWX 原生接口拒绝或版本不兼容')
  return obj(v.data)
}
function nativeList(raw:unknown){
  const data=nativeFwxData(raw)
  if(!data||!Array.isArray(data.list)||data.list.length>200||
    (data.total_num!==undefined&&data.total_num!==data.list.length))return bad('列表不完整或超出专用页面容量')
  return data.list
}
export function parseNativeWhite(raw:unknown){
  const rows=nativeList(raw).map(v=>obj(v)?.mac)
  if(rows.some(v=>typeof v!=='string'||!validFwxMac(v.toUpperCase())))return bad('白名单含非标准记录')
  const macs=rows as string[]
  if(new Set(macs.map(v=>v.toUpperCase())).size!==macs.length)return bad('白名单存在重复 MAC，请原生核对')
  return macs.sort((a,b)=>a.toUpperCase().localeCompare(b.toUpperCase()))
}
const time=(v:unknown):v is string=>typeof v==='string'&&/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v)
const safeName=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=40&&/^[\p{L}\p{N} _.-]+$/u.test(v)
export const appId=(v:unknown):v is string=>{
  if(typeof v!=='string'||!(/^[1-9]\d{0,8}(?:-[1-9]\d{0,8})?$/.test(v)))return false
  const [a,b]=v.split('-').map(Number);return b===undefined||a!<=b
}
export interface FilterSchedule{weekdays:number[];start_time:string;end_time:string}
export interface FilterInput{name:string;mode:1|2;user_mac:string;enabled:0|1;filter_quic:0|1;time_rules:FilterSchedule[];app_ids:string[]}
export interface FilterRow extends FilterInput{id:number;editable:boolean}
export function validateFilter(input:FilterInput):FilterInput{
  if(!safeName(input.name)||![1,2].includes(input.mode)||![0,1].includes(input.enabled)||![0,1].includes(input.filter_quic)||
    (input.mode===1?input.user_mac!=='':!validFwxMac(input.user_mac.toUpperCase()))||
    !Array.isArray(input.app_ids)||!input.app_ids.length||input.app_ids.length>100||!input.app_ids.every(appId)||new Set(input.app_ids).size!==input.app_ids.length||
    !Array.isArray(input.time_rules)||!input.time_rules.length||input.time_rules.length>7)return bad('规则名称、设备、应用 ID 或时间格式无效')
  for(const t of input.time_rules)if(!t||typeof t!=='object'||!Array.isArray(t.weekdays)||!t.weekdays.length||t.weekdays.length>7||new Set(t.weekdays).size!==t.weekdays.length||t.weekdays.some(n=>!Number.isInteger(n)||n<0||n>6)||!time(t.start_time)||!time(t.end_time)||t.start_time>=t.end_time)return bad('时间段须在同一天内且星期有效')
  return {name:input.name,mode:input.mode,user_mac:input.user_mac.toUpperCase(),enabled:input.enabled,filter_quic:input.filter_quic,time_rules:input.time_rules.map(t=>({weekdays:[...t.weekdays],start_time:t.start_time,end_time:t.end_time})),app_ids:[...input.app_ids]}
}
export function parseFilterRules(raw:unknown):FilterRow[]{
  const rows=nativeList(raw).map(v=>{
    const r=obj(v)
    if(!r||typeof r.id!=='number'||!Number.isSafeInteger(r.id)||r.id<1)return bad('规则 ID 无效')
    const input={name:typeof r.name==='string'?r.name.slice(0,128):'',mode:r.mode,user_mac:typeof r.user_mac==='string'?r.user_mac:'',enabled:r.enabled,filter_quic:r.filter_quic,time_rules:r.time_rules,app_ids:r.app_ids} as FilterInput
    try{return {...validateFilter(input),id:r.id,editable:true}}
    catch{return {...input,mode:r.mode===2?2:1,enabled:r.enabled===0?0:1,filter_quic:r.filter_quic===1?1:0,time_rules:[],app_ids:[],id:r.id,editable:false} as FilterRow}
  })
  if(new Set(rows.map(r=>r.id)).size!==rows.length)return bad('存在重复规则 ID，请使用原生工具核对')
  return rows
}
function inputOf(r:FilterRow):FilterInput{const {id,editable,...input}=r;void id;void editable;return input}
export function createFwxNativeApi(client:ApiClient,tx:UciTransaction){
  const request=(api:string,data:Record<string,unknown>,write=false)=>write?client.callWrite('fwx','common',{api,data},{timeout:15000}):client.callRead('fwx','common',{api,data})
  const allowed=async(config:string)=>await client.checkAccess('ubus','fwx','common')&&await client.checkAccess('uci',config,'write')
  async function guarded<T>(config:string,fn:()=>Promise<T>){
    return tx.guardUpdate(async()=>{
      const sid=client.currentSession
      if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
      if(!await allowed(config))throw new ApiError('permission','缺少插件原生权限')
      const st=await client.callRead<Record<string,unknown>>('mywrt.update','status')
      if(st.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(st.state))||!noChanges(await client.callRead('uci','changes')))return bad('存在软件包操作或未提交配置')
      if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
      const result=await fn()
      if(client.currentSession!==sid)throw new ApiError('auth','会话已改变，需核对结果')
      return result
    })
  }
  const candidates=async()=>parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))
  async function whiteRows(mode:WhiteMode){
    if(!Object.hasOwn(methods,mode))return bad('未知白名单')
    return parseNativeWhite(await request(methods[mode][0],mode==='recordwhite'?{page:1,page_size:200}:{}))
  }
  const rules=async()=>parseFilterRules(await request('get_filter_rules',{}))
  async function workMode():Promise<0|1>{
    const r=nativeFwxData(await request('get_work_mode',{}))
    if(r?.work_mode!==0&&r?.work_mode!==1)throw new ApiError('unsupported','未识别到 FWX 工作模式')
    return r.work_mode
  }
  return {
    async workMode(){return {mode:await workMode(),canWrite:await allowed('fwx')}},
    async setWorkMode(before:0|1,next:0|1){
      if(![0,1].includes(before)||![0,1].includes(next)||before===next)return bad('工作模式无效或无变化')
      return guarded('fwx',async()=>{
        if(await workMode()!==before)return bad('工作模式已变化')
        nativeFwxData(await request('set_work_mode',{work_mode:next},true))
        if(await workMode()!==next)return bad('未核对工作模式，请勿重复执行')
      })
    },
    async whitelist(mode:WhiteMode){const macs=await whiteRows(mode);return {macs,candidates:await candidates(),canWrite:await allowed(methods[mode][3])}},
    async changeWhite(mode:WhiteMode,before:string[],mac:string,remove:boolean){
      if(!Object.hasOwn(methods,mode)||!validFwxMac(mac.toUpperCase())||typeof remove!=='boolean')return bad('MAC 或操作无效')
      const m=methods[mode]
      return guarded(m[3],async()=>{
        const rows=await whiteRows(mode),actual=rows.find(v=>v.toUpperCase()===mac.toUpperCase())
        if(!same(rows,before)||!!actual!==remove)return bad('白名单已变化，请重新读取')
        if(!remove&&(rows.length>=199||!(await candidates()).some(v=>v.mac===mac.toUpperCase())))return bad('只能添加有效租约设备且不得超过容量')
        nativeFwxData(await request(remove?m[2]:m[1],remove?{mac:actual!}:{mac_list:[mac.toUpperCase()]},true))
        const after=await whiteRows(mode)
        const expected=(remove?rows.filter(v=>v!==actual):[...rows,mac.toUpperCase()]).map(v=>v.toUpperCase()).sort()
        if(!same(after.map(v=>v.toUpperCase()).sort(),expected))return bad('写入结果不一致，请勿重复执行')
        return after
      })
    },
    async filters(){return {rows:await rules(),candidates:await candidates(),canWrite:await allowed('appfilter')}},
    async saveFilter(before:FilterRow|null,input:FilterInput){
      const v=validateFilter(input)
      return guarded('appfilter',async()=>{
        const current=await rules()
        if(before&&(!before.editable||!same(current.find(r=>r.id===before.id),before)))return bad('规则已变化或不支持编辑')
        if(v.mode===2&&(!before||before.user_mac!==v.user_mac)&&!(await candidates()).some(r=>r.mac===v.user_mac))return bad('目标设备没有有效租约')
        if(!before&&current.length>=199)return bad('规则数量超限')
        nativeFwxData(await request(before?'update_filter_rule':'add_filter_rule',before?{id:before.id,...v}:{...v},true))
        const after=await rules(),r=before?after.find(x=>x.id===before.id):after.find(x=>!current.some(y=>y.id===x.id))
        if(!r?.editable||!same(inputOf(r),v)||after.length!==current.length+(before?0:1)||current.some(x=>x.id!==before?.id&&!same(x,after.find(y=>y.id===x.id))))return bad('规则写入未完整核对，请勿重复执行')
        return r
      })
    },
    async removeFilter(before:FilterRow){
      return guarded('appfilter',async()=>{
        const current=await rules()
        if(!before.editable||!same(current.find(x=>x.id===before.id),before))return bad('规则已变化或不支持删除')
        nativeFwxData(await request('delete_filter_rule',{id:before.id},true))
        const after=await rules()
        if(!same(current.filter(x=>x.id!==before.id),after))return bad('删除结果未核对，请勿重复执行')
      })
    }
  }
}
