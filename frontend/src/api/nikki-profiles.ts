import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,noChanges,uciValues,type UciTransaction,type UciSection} from './uci-transaction'
const idOk=(v:string)=>/^[A-Za-z0-9_]{1,48}$/.test(v)
const str=(v:unknown)=>typeof v==='string'&&v.length<=96&&!/[\x00-\x1f\x7f]/.test(v)?v:''
const bad=(s:string):never=>{throw new ApiError('invalid',s)}
export function subscriptionUrl(value:string){
  if(typeof value!=='string'||value.length>2048||!/^https:\/\//.test(value)||/[\s\x00-\x1f\x7f\\]/.test(value))return bad('请输入有效 HTTPS 订阅地址')
  try{const u=new URL(value);if(!u.hostname||u.username||u.password||u.hash)return bad('不支持 URL 用户名、密码或片段')}catch{return bad('订阅地址无效')}
  return value
}
export function projectSubscriptions(rows:Record<string,UciSection>){
  return Object.entries(rows).filter(([id,s])=>idOk(id)&&s['.type']==='subscription').map(([id,s])=>({id,used:str(s.used),total:str(s.total),expire:str(s.expire),updated:str(s.update),agent:['clash','clash.meta','mihomo'].includes(str(s.user_agent))?str(s.user_agent):'',prefer:['remote','local'].includes(str(s.prefer))?str(s.prefer):'',configured:typeof s.url==='string'&&!!s.url,editable:typeof s.url==='string'&&!!s.url&&['clash','clash.meta','mihomo'].includes(str(s.user_agent))&&['remote','local'].includes(str(s.prefer))}))
}
export function headerInput(name:string,value:string,forInfo:boolean,forContent:boolean){
  if(typeof name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(name)||/^(host|content-length|transfer-encoding|connection|proxy-authorization|upgrade|expect|te|trailer)$/i.test(name)||typeof value!=='string'||!value.trim()||value.length>2048||/[\x00-\x1f\x7f]/.test(value)||typeof forInfo!=='boolean'||typeof forContent!=='boolean'||(!forInfo&&!forContent))return bad('请求头格式、作用范围或长度不支持')
  return {name,value,for_info:forInfo?'1':'0',for_content:forContent?'1':'0'}
}
export function projectHeaders(rows:Record<string,UciSection>){
  return Object.entries(rows).filter(([id,s])=>idOk(id)&&s['.type']==='subscription_header'&&typeof s.subscription==='string'&&idOk(s.subscription)&&typeof s.name==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(s.name)).map(([id,s])=>({id,subscription:String(s.subscription),name:String(s.name),forInfo:s.for_info==='1',forContent:s.for_content==='1',configured:typeof s.value==='string'&&!!s.value}))
}
export function createNikkiProfilesApi(client:ApiClient,tx:UciTransaction){
  const read=async(type:string)=>uciValues(await client.callRead('uci','get',{config:'nikki',type}))
  return {
    async read(){
      const [all,configs,headers]=await Promise.all([read('subscription'),read('config'),read('subscription_header')])
      const s=configs.config
      if(!s||s['.type']!=='config')return bad('未识别 Nikki 标准配置')
      const profile=str(s.profile)
      return {rows:projectSubscriptions(all),headers:projectHeaders(headers),active:profile.startsWith('subscription:')&&idOk(profile.slice(13))?profile.slice(13):'',enabled:s.enabled==='1'?true:s.enabled==='0'?false:null,canSet:await configPermissions(client,'nikki',['set']),canAdd:await configPermissions(client,'nikki',['add']),canRemove:await configPermissions(client,'nikki',['delete']),canUpdate:await client.checkAccess('ubus','luci.nikki','update_subscription')}
    },
    async save(id:string,url:string,agent:string,prefer:string,create:boolean){
      const value=subscriptionUrl(url)
      if(!idOk(id)||!['clash','clash.meta','mihomo'].includes(agent)||!['remote','local'].includes(prefer)||typeof create!=='boolean')return bad('订阅名称或选项无效')
      return tx.run(async()=>{
        const rows=await read('subscription'),old=rows[id],values={url:value,user_agent:agent,prefer}
        if(create){
          // Check all section types for name conflicts, without projecting raw options.
          const all=uciValues(await client.callRead('uci','get',{config:'nikki'}))
          if(Object.hasOwn(all,id))return bad('配置名称已存在')
          return {config:'nikki',verifyType:'subscription',method:'add',args:{type:'subscription',name:id,values},label:'新增 Nikki 订阅 '+id,
            matches:raw=>['set','add'].some(cmd=>exactDeltas(raw,'nikki',[[cmd,id,'subscription'],...Object.entries(values).map(([k,v])=>['set',id,k,v])])),
            verify:rows=>rows[id]?.['.type']==='subscription'&&Object.entries(values).every(([k,v])=>rows[id]?.[k]===v)}
        }
        if(!old||!projectSubscriptions({[id]:old})[0]?.editable)return bad('订阅不存在或非标准配置')
        const delta=Object.entries(values).filter(([k,v])=>old[k]!==v)
        if(!delta.length)return bad('订阅没有变化')
        return {config:'nikki',verifyType:'subscription',method:'set',args:{section:id,values:Object.fromEntries(delta)},label:'修改 Nikki 订阅 '+id,
          matches:raw=>exactDeltas(raw,'nikki',delta.map(([k,v])=>['set',id,k,v])),
          verify:rows=>rows[id]?.['.type']==='subscription'&&Object.entries(values).every(([k,v])=>rows[id]?.[k]===v)}
      })
    },
    async saveHeader(subscription:string,id:string,name:string,value:string,forInfo:boolean,forContent:boolean){
      const values={subscription,...headerInput(name,value,forInfo,forContent)}
      if(!idOk(subscription)||(id&&!idOk(id)))return bad('请求头标识无效')
      return tx.run(async()=>{
        const [subs,headers]=await Promise.all([read('subscription'),read('subscription_header')])
        if(!projectSubscriptions(subs).some(r=>r.id===subscription&&r.configured))return bad('订阅不存在')
        if(Object.entries(headers).some(([key,h])=>key!==id&&h.subscription===subscription&&typeof h.name==='string'&&h.name.toLowerCase()===name.toLowerCase()))return bad('同名请求头已存在')
        if(!id){
          const section='mywrt_hdr_'+Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('')
          const all=uciValues(await client.callRead('uci','get',{config:'nikki'}))
          if(Object.hasOwn(all,section))return bad('请求头标识冲突')
          return {config:'nikki',verifyType:'subscription_header',method:'add',args:{type:'subscription_header',name:section,values},label:'新增订阅请求头',matches:raw=>['set','add'].some(cmd=>exactDeltas(raw,'nikki',[[cmd,section,'subscription_header'],...Object.entries(values).map(([k,v])=>['set',section,k,v])])),verify:rows=>rows[section]?.['.type']==='subscription_header'&&Object.entries(values).every(([k,v])=>rows[section]?.[k]===v)}
        }
        if(!projectHeaders(headers).some(h=>h.id===id&&h.subscription===subscription))return bad('请求头已变化')
        const old=headers[id]!,delta=Object.entries(values).filter(([k,v])=>old[k]!==v)
        if(!delta.length)return bad('请求头没有变化')
        return {config:'nikki',verifyType:'subscription_header',method:'set',args:{section:id,values:Object.fromEntries(delta)},label:'修改订阅请求头',matches:raw=>exactDeltas(raw,'nikki',delta.map(([k,v])=>['set',id,k,v])),verify:rows=>rows[id]?.['.type']==='subscription_header'&&Object.entries(values).every(([k,v])=>rows[id]?.[k]===v)}
      })
    },
    async removeHeader(subscription:string,id:string){
      if(!idOk(subscription)||!idOk(id))return bad('请求头标识无效')
      return tx.run(async()=>{
        if(!projectHeaders(await read('subscription_header')).some(h=>h.id===id&&h.subscription===subscription))return bad('请求头已变化')
        return {config:'nikki',verifyType:'subscription_header',method:'delete',args:{section:id},label:'删除订阅请求头',matches:raw=>exactDeltas(raw,'nikki',[['remove',id]]),verify:rows=>!Object.hasOwn(rows,id)}
      })
    },
    async remove(id:string){
      if(!idOk(id))return bad('订阅名称无效')
      return tx.run(async()=>{
        const [rows,configs,headers]=await Promise.all([read('subscription'),read('config'),read('subscription_header')])
        if(!projectSubscriptions(rows).some(r=>r.id===id)||configs.config?.['.type']!=='config'||configs.config?.profile==='subscription:'+id||Object.values(headers).some(h=>h.subscription===id))return bad('仅允许移除未选用且没有自定义请求头的订阅；其他情况使用原生管理')
        return {config:'nikki',verifyType:'subscription',method:'delete',args:{section:id},label:'删除未使用 Nikki 订阅 '+id,matches:raw=>exactDeltas(raw,'nikki',[['remove',id]]),verify:all=>!Object.hasOwn(all,id)}
      })
    },
    async activate(id:string){
      if(!idOk(id))return bad('订阅名称无效')
      return tx.run(async()=>{
        const [subs,configs]=await Promise.all([read('subscription'),read('config')]),s=configs.config
        if(!projectSubscriptions(subs).some(r=>r.id===id&&r.configured)||!s||s['.type']!=='config'||s.test_profile!=='1'||s.profile!==undefined&&typeof s.profile!=='string')return bad('需要标准订阅及已启用的配置检测')
        const value='subscription:'+id
        if(s.profile===value)return bad('已选择该订阅')
        return {config:'nikki',verifyType:'config',method:'set',args:{section:'config',values:{profile:value}},label:'切换 Nikki 订阅 '+id,
          matches:raw=>exactDeltas(raw,'nikki',[['set','config','profile',value]]),verify:rows=>rows.config?.profile===value}
      })
    },
    async update(id:string){
      if(!idOk(id))return bad('订阅名称无效')
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router'||!await client.checkAccess('ubus','luci.nikki','update_subscription')||!await client.checkAccess('uci','nikki','write'))throw new ApiError('permission','缺少原生订阅更新权限')
        const state=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(state.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(state.state))||!noChanges(await client.callRead('uci','changes')))return bad('存在更新或未提交配置')
        const row=projectSubscriptions(await read('subscription')).find(r=>r.id===id)
        if(!row?.configured||client.currentSession!==sid)return bad('订阅不可用或会话已变化')
        const result=await client.callWrite<{success?:unknown}>('luci.nikki','update_subscription',{section_id:id},{timeout:120000})
        if(result.success!==true||client.currentSession!==sid)return bad('原生订阅更新未确认成功，请核对插件状态')
        const after=projectSubscriptions(await read('subscription')).find(r=>r.id===id)
        if(!after?.configured||client.currentSession!==sid)return bad('无法重新核对订阅')
        return after
      })
    }
  }
}
