import type {ApiClient} from './client'
import {ApiError} from './errors'
type Value=boolean|string|null
export interface PluginFlag {label:string;value:Value}
export interface PluginAccessRow {enabled:boolean|null;dns:boolean|null;proxy:boolean|null;macs:string[];ipv4:string[];ipv6:string[]}
export interface PluginSummary {kind:'nikki'|'oaf';flags:PluginFlag[];rules:PluginAccessRow[];truncated:boolean}
const flag=(v:unknown):boolean|null=>v==='1'||v===1||v===true?true:v==='0'||v===0||v===false?false:null
const mode=(v:unknown,allowed:string[]):string|null=>typeof v==='string'&&allowed.includes(v)?v:null
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const values=(raw:unknown)=>obj(obj(raw)?.values)
const list=(v:unknown,regex:RegExp):string[]=>{
  const items=Array.isArray(v)?v:typeof v==='string'?v.split(/\s+/):[]
  return items.filter((x):x is string=>typeof x==='string'&&regex.test(x)).slice(0,100)
}
export function parseNikki(raw:unknown):PluginSummary {
  const rows=values(raw)
  const proxy=obj(rows?.proxy)
  const config=obj(rows?.config)
  if(!rows||proxy?.['.type']!=='proxy'||config?.['.type']!=='config')throw new ApiError('unsupported','未识别到标准 Nikki 配置')
  const flags:PluginFlag[]=[
    {label:'Nikki 启用配置',value:flag(config.enabled)},
    ...[['代理配置','enabled'],['IPv4 代理','ipv4_proxy'],['IPv6 代理','ipv6_proxy'],['IPv4 DNS 劫持','ipv4_dns_hijack'],['IPv6 DNS 劫持','ipv6_dns_hijack'],['路由器自身代理','router_proxy'],['LAN 代理','lan_proxy']].map(([label,k])=>({label:label!,value:flag(proxy[k!])})),
    {label:'TCP 代理方式',value:mode(proxy.tcp_mode,['redirect','tproxy','tun'])},
    {label:'UDP 代理方式',value:mode(proxy.udp_mode,['tproxy','tun'])},
  ]
  const acl=Object.values(rows).map(obj).filter(s=>s?.['.type']==='lan_access_control')
  const rules=acl.slice(0,100).map(s=>({
    enabled:flag(s?.enabled),dns:flag(s?.dns),proxy:flag(s?.proxy),
    macs:list(s?.mac,/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/),
    ipv4:list(s?.ip,/^[0-9.]{7,15}$/),
    ipv6:list(s?.ip6,/^[0-9A-Fa-f:.]{2,45}$/),
  }))
  return {kind:'nikki',flags,rules,truncated:acl.length>100}
}
export function parseOaf(raw:unknown):PluginSummary {
  const rows=values(raw)
  if(!rows)throw new ApiError('unsupported','未识别到 FWX 配置')
  const fields=[['appfilter','应用过滤'],['macfilter','MAC 过滤'],['record','访问记录']]
  const flags=fields.map(([key,label])=>{
    const s=obj(rows[key!])
    return {label:label!,value:s&&s['.type']===key?flag(s.enable):null}
  })
  if(flags.every(f=>f.value===null))throw new ApiError('unsupported','FWX 配置结构未知')
  return {kind:'oaf',flags,rules:[],truncated:false}
}
export function createPluginConfigApi(client:ApiClient){
  return {
    async read(id:string,signal?:AbortSignal):Promise<PluginSummary|null>{
      const config=id==='nikki'?'nikki':['openappfilter','fwx-appfilter'].includes(id)?'fwx':null
      if(!config)return null
      if(!await client.checkAccess('uci',config,'read'))throw new ApiError('permission','缺少插件原生配置读取权限')
      // Only selected types/options are projected. Nikki profiles, subscriptions,
      // auth, proxy secrets and FWX feature tokens are never returned to the UI.
      // Request named types individually rather than reading full plugin config.
      const types=config==='nikki'?['config','proxy','lan_access_control']:['appfilter','macfilter','record']
      const results=await Promise.all(types.map(type=>client.callRead<unknown>('uci','get',{config,type},{signal})))
      const all:Record<string,unknown>=Object.create(null)
      for(const raw of results){
        const sections=values(raw)
        if(!sections)throw new ApiError('invalid','插件配置响应异常')
        for(const [name,s] of Object.entries(sections))all[name]=s
      }
      return config==='nikki'?parseNikki({values:all}):parseOaf({values:all})
    }
  }
}
