import type {ApiClient} from './client'
import {ApiError} from './errors'
import {uciValues,type UciSection} from './uci-transaction'
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const str=(v:unknown)=>typeof v==='string'?v:''
const bounded=(v:unknown,max=128)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)?v:''
const ipv6=(v:unknown):v is string=>{
  if(typeof v!=='string'||v.length>45||!v.includes(':')||!/^[:a-fA-F0-9.]+$/.test(v))return false
  try{new URL('http://['+v+']/');return true}catch{return false}
}
const records=(v:unknown)=>Array.isArray(v)?v.slice(0,256).map(obj).filter((v):v is Record<string,unknown>=>!!v):[]
function prefix(v:Record<string,unknown>):string|null{
  return ipv6(v.address)&&typeof v.mask==='number'&&Number.isInteger(v.mask)&&v.mask>=0&&v.mask<=128?v.address+'/'+v.mask:null
}
export function projectIpv6(raw:unknown){
  const all=obj(raw)?.interface
  if(!Array.isArray(all)||all.length>512)throw new ApiError('invalid','接口响应无效')
  return records(all).map(s=>({
    name:bounded(s.interface,64),proto:bounded(s.proto,32),up:typeof s.up==='boolean'?s.up:null,
    addresses:records(s['ipv6-address']).map(prefix).filter((v):v is string=>!!v),
    delegated:records(s['ipv6-prefix']).map(prefix).filter((v):v is string=>!!v),
    assigned:records(s['ipv6-prefix-assignment']).map(prefix).filter((v):v is string=>!!v),
    gateways:records(s.route).filter(r=>r.target==='::'&&r.mask===0&&ipv6(r.nexthop)).map(r=>String(r.nexthop)),
    dns:Array.isArray(s['dns-server'])?s['dns-server'].filter(ipv6).slice(0,32):[],
  })).filter(s=>s.name&&(s.addresses.length||s.delegated.length||s.assigned.length||s.gateways.length||s.dns.length||s.proto==='dhcpv6'||s.name==='wan6'))
}
const list=(v:unknown)=>Array.isArray(v)?v:typeof v==='string'?[v]:[]
const flag=(v:unknown)=>['1','on'].includes(String(v))?true:['0','off'].includes(String(v))?false:null
export function projectManagement(sections:Record<string,UciSection>,kind:'uhttpd'|'dropbear'){
  return Object.entries(sections).filter(([,s])=>s['.type']===kind).map(([section,s])=>({
    section:bounded(section,64),
    http:kind==='uhttpd'?list(s.listen_http).map(v=>bounded(v)).filter(Boolean):[],
    https:kind==='uhttpd'?list(s.listen_https).map(v=>bounded(v)).filter(Boolean):[],
    redirect:kind==='uhttpd'?flag(s.redirect_https):null,
    enabled:kind==='dropbear'?flag(s.enable):null,
    port:kind==='dropbear'&&/^\d{1,5}$/.test(str(s.Port))&&Number(s.Port)>0&&Number(s.Port)<=65535?str(s.Port):null,
    interface:kind==='dropbear'?bounded(s.Interface,64):'',
    password:kind==='dropbear'?flag(s.PasswordAuth):null,
    rootPassword:kind==='dropbear'?flag(s.RootPasswordAuth):null,
  }))
}
export function createAdvancedStatusApi(client:ApiClient){
  return {
    async ipv6(signal?:AbortSignal){return projectIpv6(await client.callRead('network.interface','dump',{},{signal}))},
    async management(signal?:AbortSignal){
      const results=await Promise.allSettled((['uhttpd','dropbear'] as const).map(async config=>{
        if(!await client.checkAccess('uci',config,'read'))throw new ApiError('permission','缺少 '+config+' 配置读取权限')
        return projectManagement(uciValues(await client.callRead('uci','get',{config,type:config},{signal})),config)
      }))
      return {web:results[0]?.status==='fulfilled'?results[0].value:null,ssh:results[1]?.status==='fulfilled'?results[1].value:null}
    }
  }
}
