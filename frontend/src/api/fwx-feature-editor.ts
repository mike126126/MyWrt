import type {ApiClient} from './client'
import {ApiError} from './errors'
import {nativeFwxData} from './fwx-native'
import {noChanges,type UciTransaction} from './uci-transaction'
type Payload={position:number;value:string}
export type CustomFeature={protocol:'tcp'|'udp';dest_port:string;domain:string;uri:string;payload:Payload[]}
export type CustomApp={appid:number;class_id:number;name:string;features:CustomFeature[]}
const bad=(s:string):never=>{throw new ApiError('invalid',s)}
const record=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const only=(r:Record<string,unknown>,keys:string[])=>Object.keys(r).every(k=>keys.includes(k))
const bytes=(v:string)=>new TextEncoder().encode(v).length
function text(v:unknown,max:number,name=false):v is string{return typeof v==='string'&&bytes(v)<=max&&!/[\x00-\x1f\x7f~:;, \[\]]/.test(name?v.replaceAll(' ',''):v)&&(!name||v.length>0&&v===v.trim())}
function port(v:unknown):v is string{
  if(v==='')return true
  if(typeof v!=='string'||!/^([1-9]\d{0,4})(-[1-9]\d{0,4})?$/.test(v))return false
  const [a,b]=v.split('-').map(Number);return a!<=65535&&(b===undefined||b>=a!&&b<=65535)
}
export function featureInput(raw:unknown):CustomFeature{
  const r=record(raw)
  if(!r||!only(r,['protocol','dest_port','domain','uri','payload'])||(r.protocol!=='tcp'&&r.protocol!=='udp')||!port(r.dest_port)||!text(r.domain,31)||!text(r.uri,63)||!Array.isArray(r.payload)||r.payload.length>15)return bad('特征格式不支持')
  const payload=r.payload.map(v=>{const p=record(v);if(!p||!only(p,['position','value'])||typeof p.position!=='number'||!Number.isInteger(p.position)||p.position< -2147483648||p.position>2147483647||typeof p.value!=='string'||!/^[0-9a-f]{2}$/.test(p.value))return bad('字节匹配格式无效');return {position:p.position,value:p.value}})
  if(!r.dest_port&&!r.domain&&!r.uri&&!payload.length)return bad('至少指定一个匹配条件')
  if(bytes([r.protocol,'',r.dest_port,r.domain,r.uri,payload.map(p=>p.position+':'+p.value).join(',')].join(';'))>127)return bad('特征超出原生长度限制')
  return {protocol:r.protocol,dest_port:r.dest_port,domain:r.domain,uri:r.uri,payload}
}
export function customApps(raw:unknown):CustomApp[]{
  if(!Array.isArray(raw)||raw.length>64)return bad('自定义应用数量或格式不支持')
  const apps=raw.map(v=>{
    const r=record(v)
    if(!r||!only(r,['appid','class_id','name','features','icon'])||typeof r.appid!=='number'||!Number.isSafeInteger(r.appid)||typeof r.class_id!=='number'||!Number.isInteger(r.class_id)||r.class_id<1||r.class_id>256||r.appid-r.class_id*1000<900||r.appid-r.class_id*1000>999||!text(r.name,63,true)||!Array.isArray(r.features)||!r.features.length||r.features.length>16)return bad('应用格式不支持，保留原生编辑')
    return {appid:r.appid,class_id:r.class_id,name:r.name,features:r.features.map(featureInput)}
  })
  if(new Set(apps.map(a=>a.appid)).size!==apps.length||new Set(apps.map(a=>a.name)).size!==apps.length)return bad('应用 ID 或名称重复')
  return apps.sort((a,b)=>a.class_id-b.class_id||a.appid-b.appid)
}
export function nextCustomApps(before:CustomApp[],input:{appid:number;class_id:number;name:string;features:CustomFeature[]},remove=false){
  const rows=customApps(before),existing=rows.find(a=>a.appid===input.appid)
  if(remove){if(!existing)return bad('应用不存在');return rows.filter(a=>a.appid!==input.appid)}
  if(input.appid&&(!existing||existing.class_id!==input.class_id))return bad('不改变已有应用分类和 ID，避免影响过滤引用')
  let id=input.appid
  if(!id){for(let suffix=900;suffix<=999;suffix++){const candidate=input.class_id*1000+suffix;if(!rows.some(a=>a.appid===candidate)){id=candidate;break}}}
  if(!id)return bad('无可分配应用 ID')
  return customApps([...rows.filter(a=>a.appid!==input.appid),{...input,appid:id}])
}
export function createFwxFeatureEditor(client:ApiClient,tx:UciTransaction){
  const get=async()=>customApps(nativeFwxData(await client.callRead('fwx','common',{api:'get_custom_feature',data:{}}))?.app_list)
  const classes=async()=>{
    const raw=nativeFwxData(await client.callRead('fwx','common',{api:'get_custom_feature_class_list',data:{}}))?.class_list
    if(!Array.isArray(raw)||raw.length>256)return bad('分类列表不支持')
    const result=raw.map(v=>{const r=record(v);if(!r||typeof r.class_id!=='number'||!Number.isInteger(r.class_id)||r.class_id<1||r.class_id>256||typeof r.class_name!=='string'||!r.class_name||bytes(r.class_name)>256)return bad('分类格式不支持');return {id:r.class_id,name:r.class_name}})
    if(new Set(result.map(r=>r.id)).size!==result.length)return bad('分类 ID 重复')
    return result
  }
  const allowed=async()=>await client.checkAccess('ubus','fwx','common')&&await client.checkAccess('uci','fwx','write')
  return {
    async read(){return {apps:await get(),classes:await classes(),canWrite:await allowed()}},
    async save(before:CustomApp[],input:CustomApp,remove=false){
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
        if(!await allowed())throw new ApiError('permission','缺少插件原生权限')
        const update=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(update.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(update.state))||!noChanges(await client.callRead('uci','changes')))return bad('存在软件包操作或未提交配置')
        const current=await get()
        if(JSON.stringify(current)!==JSON.stringify(customApps(before)))return bad('特征库已变化，请重新读取')
        const next=nextCustomApps(current,input,remove)
        const ids=new Set((await classes()).map(r=>r.id))
        if(next.some(a=>!ids.has(a.class_id))||JSON.stringify(next)===JSON.stringify(current))return bad('分类未知或没有变化')
        if(client.currentSession!==sid||JSON.stringify(await get())!==JSON.stringify(current))return bad('会话或特征库已变化')
        nativeFwxData(await client.callWrite('fwx','common',{api:'set_custom_feature',data:{app_list:next}},{timeout:20000}))
        if(client.currentSession!==sid||JSON.stringify(await get())!==JSON.stringify(next))return bad('特征库写入或重载结果不明确，请勿重复执行')
        return next
      })
    }
  }
}
