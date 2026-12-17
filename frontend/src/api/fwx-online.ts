import type {ApiClient} from './client'
import {ApiError} from './errors'
import {nativeFwxData} from './fwx-native'
import {noChanges,type UciTransaction} from './uci-transaction'
const bad=(s:string):never=>{throw new ApiError('invalid',s)}
const obj=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const text=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)?v:''
const n=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:0
export function onlineCatalog(raw:unknown){
  const data=nativeFwxData(raw),rows=data?.files
  if(!Array.isArray(rows)||rows.length>256)return bad('在线特征库列表格式未知')
  const result=rows.map(v=>{
    const r=obj(v),id=text(r?.id,64),version=text(r?.version,64),lang=text(r?.lang,2),md5=text(r?.md5,32).toLowerCase()
    if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)||!version||!['cn','en'].includes(lang)||!r)return bad('在线特征库条目无效')
    return {id,version,lang,md5:/^[a-f0-9]{32}$/.test(md5)?md5:'',free:r.free===1,count:n(r.count),date:text(r.date,32),description:text(r.desc,256)}
  })
  if(new Set(result.map(r=>r.id+' '+r.lang)).size!==result.length)return bad('特征库条目重复')
  return result
}
export function onlineStatus(raw:unknown){
  const d=nativeFwxData(raw),state=text(d?.state,16),stage=text(d?.stage,16)
  if(!['idle','running','failed','success'].includes(state)||!['idle','downloading','extracting','validating'].includes(stage))return bad('在线更新状态格式未知')
  return {state,stage,code:n(d?.status_code),id:/^[A-Za-z0-9_-]{1,64}$/.test(text(d?.id,64))?text(d?.id,64):'',total:n(d?.download_total),downloaded:n(d?.download_now),elapsed:n(d?.elapsed)}
}
export function createFwxOnlineApi(client:ApiClient,tx:UciTransaction){
  const read=(api:string,data:Record<string,unknown>={})=>client.callRead('fwx','common',{api,data},{timeout:15000})
  const status=async()=>onlineStatus(await read('get_feature_online_update_status'))
  const list=async()=>onlineCatalog(await read('get_feature_online_list',{lang:'cn',refresh:0}))
  const allowed=async()=>await client.checkAccess('ubus','fwx','common')&&await client.checkAccess('uci','fwx','write')
  async function change<T>(fn:()=>Promise<T>){
    return tx.guardUpdate(async()=>{
      const sid=client.currentSession
      if(!sid||!client.isAuthenticated||client.mode!=='router'||!await allowed())throw new ApiError('permission','缺少原生特征库管理权限')
      const u=await client.callRead<Record<string,unknown>>('mywrt.update','status')
      if(u.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(u.state))||!noChanges(await client.callRead('uci','changes'))||(await status()).state==='running')return bad('存在其他更新或未提交配置')
      if(client.currentSession!==sid)throw new ApiError('auth','会话已变化')
      const r=await fn()
      if(client.currentSession!==sid)throw new ApiError('auth','会话已变化')
      return r
    })
  }
  return {
    status,list,allowed,
    async refresh(){
      return change(async()=>onlineCatalog(await client.callWrite('fwx','common',{api:'get_feature_online_list',data:{lang:'cn',refresh:1}},{timeout:125000})))
    },
    async start(row:ReturnType<typeof onlineCatalog>[number]){
      return change(async()=>{
        if(!/^[a-f0-9]{32}$/.test(row.md5))return bad('缺少原生发布清单摘要，不能专用更新')
        const current=(await list()).find(r=>r.id===row.id&&r.lang===row.lang)
        if(!current||JSON.stringify(current)!==JSON.stringify(row))return bad('在线清单已变化，请重新读取')
        const r=onlineStatus(await client.callWrite('fwx','common',{api:'start_feature_online_update',data:{id:row.id,lang:row.lang,md5:row.md5}},{timeout:20000}))
        if(r.id!==row.id||!['running','success'].includes(r.state))return bad('原生更新未确认启动')
        return r
      })
    }
  }
}
