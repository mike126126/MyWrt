import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,uciValues,type UciTransaction} from './uci-transaction'
import {parseLeaseCandidates} from './reservations'
import {validFwxMac} from './fwx-control'
type Value=boolean|string|null
export interface PluginFlag {label:string;value:Value}
export interface PluginAccessRow {section:string;editable:boolean;managed:boolean;enabled:boolean|null;dns:boolean|null;proxy:boolean|null;macs:string[];ipv4:string[];ipv6:string[]}
export interface PluginSummary {kind:'nikki'|'oaf'|'tailscale';flags:PluginFlag[];rules:PluginAccessRow[];truncated:boolean;canEdit?:boolean;canAddRemove?:boolean;canOrder?:boolean;globalSwitches?:NikkiSwitch[];mixin?:NikkiMixin}
export type NikkiMixin={mode:string;log_level:string;dns_mode:string;dns_ipv6:string;ipv6:string;selection_cache:string}
const MIXIN_OPTIONS:Record<keyof NikkiMixin,string[]>={mode:['rule','global','direct'],log_level:['silent','error','warning','info','debug'],dns_mode:['fake-ip','redir-host'],dns_ipv6:['0','1'],ipv6:['0','1'],selection_cache:['0','1']}
export function projectMixin(raw:unknown):NikkiMixin|undefined{
  const s=obj(raw)
  if(s?.['.type']!=='mixin')return undefined
  return Object.fromEntries(Object.entries(MIXIN_OPTIONS).map(([k,opts])=>[k,typeof s[k]==='string'&&opts.includes(s[k] as string)?s[k]:''])) as NikkiMixin
}
export function nikkiPriorityOrder(rows:Record<string,unknown>,section:string){
  const entries=Object.entries(rows)
  if(entries.length>512||entries.some(([k,v])=>! /^[A-Za-z0-9_]{1,64}$/.test(k)||!obj(v)||!Number.isInteger(obj(v)?.['.index'])))throw new ApiError('unsupported','无法核对完整 Nikki 配置顺序')
  const old=entries.sort((a,b)=>Number(obj(a[1])?.['.index'])-Number(obj(b[1])?.['.index']))
  if(old.some((r,i)=>obj(r[1])?.['.index']!==i))throw new ApiError('unsupported','Nikki 配置顺序不连续')
  if(!editableNikkiRule(section,rows[section]))throw new ApiError('invalid','仅允许提升标准单 MAC 规则')
  const before=old.map(([k])=>k),first=old.findIndex(([,v])=>obj(v)?.['.type']==='lan_access_control'),index=before.indexOf(section)
  if(first<0||index<=first)throw new ApiError('invalid','已经是首个 LAN 规则')
  const after=[...before];after.splice(index,1);after.splice(first,0,section)
  return {after,delta:[['order',section,first]]}
}
export const NIKKI_SWITCHES=['router_proxy','lan_proxy','ipv4_proxy','ipv6_proxy','ipv4_dns_hijack','ipv6_dns_hijack'] as const
export type NikkiSwitchKey=typeof NIKKI_SWITCHES[number]
export interface NikkiSwitch {key:NikkiSwitchKey;enabled:boolean}
export function nikkiSwitches(raw:unknown):NikkiSwitch[]{
  const s=obj(raw)
  if(s?.['.type']!=='proxy')return []
  return NIKKI_SWITCHES.flatMap(key=>s[key]==='0'||s[key]==='1'?[{key,enabled:s[key]==='1'}]:[])
}
const flag=(v:unknown):boolean|null=>v==='1'||v===1||v===true?true:v==='0'||v===0||v===false?false:null
const mode=(v:unknown,allowed:string[]):string|null=>typeof v==='string'&&allowed.includes(v)?v:null
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const values=(raw:unknown)=>obj(obj(raw)?.values)
const list=(v:unknown,regex:RegExp):string[]=>{
  const items=Array.isArray(v)?v:typeof v==='string'?v.split(/\s+/):[]
  return items.filter((x):x is string=>typeof x==='string'&&regex.test(x)).slice(0,100)
}
// Only a pre-existing single-MAC rule with explicitly stored boolean flags
// is eligible. Never create/reorder rules or reinterpret IP/CIDR conditions.
export function editableNikkiRule(section:string,value:unknown):{mac:string;dns:boolean;proxy:boolean}|null{
  const s=obj(value)
  if(!s||!/^cfg[0-9a-f]+$|^[A-Za-z0-9_]{1,64}$/.test(section)||s['.type']!=='lan_access_control'||
      s.enabled!=='1'||!['0','1'].includes(String(s.dns))||!['0','1'].includes(String(s.proxy))||
      typeof s.dns!=='string'||typeof s.proxy!=='string'||
      Object.keys(s).some(k=>!k.startsWith('.')&&!['enabled','mac','dns','proxy'].includes(k)))return null
  const mac=Array.isArray(s.mac)&&s.mac.length===1?s.mac[0]:typeof s.mac==='string'?s.mac:null
  if(typeof mac!=='string'||!/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(mac)||mac==='00:00:00:00:00:00'||(Number.parseInt(mac.slice(0,2),16)&1)!==0)return null
  return {mac:mac.toUpperCase(),dns:s.dns==='1',proxy:s.proxy==='1'}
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
  const acl=Object.entries(rows).map(([section,v])=>({section,s:obj(v)})).filter(r=>r.s?.['.type']==='lan_access_control')
    .sort((a,b)=>Number(a.s?.['.index']??0)-Number(b.s?.['.index']??0))
  const rules=acl.slice(0,100).map(({section,s})=>({
    section,editable:!!editableNikkiRule(section,s),managed:!!editableNikkiRule(section,s)&&/^mywrt_nikki_[0-9a-f]{12}$/.test(section)&&section==='mywrt_nikki_'+editableNikkiRule(section,s)!.mac.replaceAll(':','').toLowerCase(),
    enabled:flag(s?.enabled),dns:flag(s?.dns),proxy:flag(s?.proxy),
    macs:list(s?.mac,/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/),
    ipv4:list(s?.ip,/^[0-9.]{7,15}$/),
    ipv6:list(s?.ip6,/^[0-9A-Fa-f:.]{2,45}$/),
  }))
  return {kind:'nikki',flags,rules,truncated:acl.length>100,globalSwitches:nikkiSwitches(proxy),mixin:projectMixin(rows.mixin)}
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
export function parseTailscale(raw:unknown):PluginSummary{
  const s=obj(values(raw)?.settings)
  if(!s||s['.type']!=='settings')throw new ApiError('unsupported','未识别到标准 Tailscale 配置')
  const p=typeof s.port==='string'&&/^\d{1,5}$/.test(s.port)?Number(s.port):NaN
  return {kind:'tailscale',rules:[],truncated:false,flags:[
    {label:'UDP 监听端口配置',value:Number.isInteger(p)&&p>=1&&p<=65535?String(p):null},
    {label:'防火墙模式配置',value:mode(s.fw_mode,['nftables','iptables'])},
    {label:'标准输出日志',value:flag(s.log_stdout)},
    {label:'标准错误日志',value:flag(s.log_stderr)},
  ]}
}
export function createPluginConfigApi(client:ApiClient,tx:UciTransaction){
  return {
    async read(id:string,signal?:AbortSignal):Promise<PluginSummary|null>{
      const config=id==='nikki'?'nikki':['openappfilter','fwx-appfilter'].includes(id)?'fwx':id==='tailscale'?'tailscale':null
      if(!config)return null
      if(!await client.checkAccess('uci',config,'read'))throw new ApiError('permission','缺少插件原生配置读取权限')
      // Only selected types/options are projected. Nikki profiles, subscriptions,
      // auth, proxy secrets and FWX feature tokens are never returned to the UI.
      // Request named types individually rather than reading full plugin config.
      const types=config==='nikki'?['config','proxy','mixin','lan_access_control']:config==='fwx'?['appfilter','macfilter','record']:['settings']
      const results=await Promise.all(types.map(type=>client.callRead<unknown>('uci','get',{config,type},{signal})))
      const all:Record<string,unknown>=Object.create(null)
      for(const raw of results){
        const sections=values(raw)
        if(!sections)throw new ApiError('invalid','插件配置响应异常')
        for(const [name,s] of Object.entries(sections))all[name]=s
      }
      const result=config==='nikki'?parseNikki({values:all}):config==='fwx'?parseOaf({values:all}):parseTailscale({values:all})
      result.canEdit=config==='nikki'&&await configPermissions(client,'nikki',['set'])
      result.canAddRemove=config==='nikki'&&await configPermissions(client,'nikki',['add','delete'])
      result.canOrder=config==='nikki'&&await configPermissions(client,'nikki',['order'])
      return result
    },
    async prioritizeNikkiRule(section:string){
      return tx.run(async()=>{
        const all=uciValues(await client.callRead('uci','get',{config:'nikki'}))
        const {after,delta}=nikkiPriorityOrder(all,section)
        return {config:'nikki',method:'order',args:{sections:after},label:'提升 Nikki 单设备规则优先级',
          matches:raw=>exactDeltas(raw,'nikki',delta),
          verify:rows=>JSON.stringify(Object.entries(rows).sort((a,b)=>Number(a[1]['.index'])-Number(b[1]['.index'])).map(([k])=>k))===JSON.stringify(after)}
      })
    },
    async setMixin(key:keyof NikkiMixin,before:string,next:string){
      return tx.run(async()=>{
        if(!Object.hasOwn(MIXIN_OPTIONS,key)||!MIXIN_OPTIONS[key].includes(next)||!MIXIN_OPTIONS[key].includes(before)||before===next)throw new ApiError('invalid','无效混入选项')
        const rows=uciValues(await client.callRead('uci','get',{config:'nikki',type:'mixin'}))
        if(projectMixin(rows.mixin)?.[key]!==before)throw new ApiError('invalid','混入配置已变化')
        return {config:'nikki',method:'set',args:{section:'mixin',values:{[key]:next}},label:'Nikki 混入 '+key,
          matches:raw=>exactDeltas(raw,'nikki',[['set','mixin',key,next]]),verify:rows=>projectMixin(rows.mixin)?.[key]===next}
      })
    },
    async setNikkiSwitch(key:NikkiSwitchKey,before:boolean,next:boolean){
      return tx.run(async()=>{
        if(!NIKKI_SWITCHES.includes(key)||typeof before!=='boolean'||typeof next!=='boolean'||before===next)throw new ApiError('invalid','无效代理开关')
        const rows=uciValues(await client.callRead('uci','get',{config:'nikki',type:'proxy'}))
        if(nikkiSwitches(rows.proxy).find(s=>s.key===key)?.enabled!==before)throw new ApiError('invalid','配置已变化或格式不支持')
        const value=next?'1':'0'
        return {config:'nikki',verifyType:'proxy',method:'set',args:{section:'proxy',values:{[key]:value}},label:'Nikki '+key,
          matches:raw=>exactDeltas(raw,'nikki',[['set','proxy',key,value]]),
          verify:rows=>nikkiSwitches(rows.proxy).find(s=>s.key===key)?.enabled===next}
      })
    },
    async nikkiCandidates(){
      return parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))
    },
    async addNikkiRule(macInput:string,dns:boolean,proxy:boolean){
      return tx.run(async()=>{
        const mac=macInput.toUpperCase()
        if(!validFwxMac(mac)||typeof dns!=='boolean'||typeof proxy!=='boolean')throw new ApiError('invalid','无效 MAC 或开关')
        const all=uciValues(await client.callRead('uci','get',{config:'nikki',type:'lan_access_control'}))
        const leases=parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))
        if(!leases.some(l=>l.mac===mac))throw new ApiError('invalid','目标没有唯一有效 DHCP 租约')
        // Preserve existing order, reject any rule that already names the MAC.
        if(Object.values(all).some(s=>s.mac!==undefined&&list(s.mac,/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/).some(m=>m.toUpperCase()===mac)))throw new ApiError('invalid','MAC 已在规则中，请使用现有规则')
        const section='mywrt_nikki_'+mac.replaceAll(':','').toLowerCase()
        if(Object.hasOwn(all,section))throw new ApiError('invalid','规则名称冲突')
        const values={enabled:'1',mac:[mac],dns:dns?'1':'0',proxy:proxy?'1':'0'}
        return {config:'nikki',verifyType:'lan_access_control',method:'add',args:{type:'lan_access_control',name:section,values},
          label:'新增 Nikki 设备规则 '+mac,
          matches:raw=>['set','add'].some(cmd=>exactDeltas(raw,'nikki',[[cmd,section,'lan_access_control'],['set',section,'enabled','1'],['list-add',section,'mac',mac],['set',section,'dns',values.dns],['set',section,'proxy',values.proxy]])),
          verify:rows=>{const r=editableNikkiRule(section,rows[section]);return !!r&&r.mac===mac&&r.dns===dns&&r.proxy===proxy}}
      })
    },
    async removeNikkiRule(section:string,macInput:string){
      return tx.run(async()=>{
        const mac=macInput.toUpperCase()
        const all=uciValues(await client.callRead('uci','get',{config:'nikki',type:'lan_access_control'}))
        const before=editableNikkiRule(section,all[section])
        if(!validFwxMac(mac)||!before||before.mac!==mac||section!=='mywrt_nikki_'+mac.replaceAll(':','').toLowerCase())throw new ApiError('invalid','只允许移除 MyWrt 创建且结构未变化的规则')
        return {config:'nikki',verifyType:'lan_access_control',method:'delete',args:{section},label:'移除 Nikki 设备规则 '+mac,
          matches:raw=>exactDeltas(raw,'nikki',[['remove',section]]),verify:rows=>!Object.hasOwn(rows,section)}
      })
    },
    async setNikkiRule(section:string,mac:string,oldDns:boolean,oldProxy:boolean,dns:boolean,proxy:boolean){
      return tx.run(async()=>{
        if([oldDns,oldProxy,dns,proxy].some(v=>typeof v!=='boolean'))throw new ApiError('invalid','无效开关')
        const all=uciValues(await client.callRead('uci','get',{config:'nikki',type:'lan_access_control'}))
        const before=editableNikkiRule(section,all[section])
        if(!before||before.mac!==mac.toUpperCase()||before.dns!==oldDns||before.proxy!==oldProxy)
          throw new ApiError('invalid','规则已变化或不是受支持的单 MAC 规则，请重新读取')
        const values:Record<string,string>={}
        if(dns!==oldDns)values.dns=dns?'1':'0'
        if(proxy!==oldProxy)values.proxy=proxy?'1':'0'
        if(!Object.keys(values).length)throw new ApiError('invalid','配置没有变化')
        return {config:'nikki',verifyType:'lan_access_control',method:'set',args:{section,values},
          label:'Nikki 设备代理/DNS '+before.mac,
          matches:raw=>exactDeltas(raw,'nikki',Object.entries(values).map(([k,v])=>['set',section,k,v])),
          verify:rows=>{const r=editableNikkiRule(section,rows[section]);return !!r&&r.mac===before.mac&&r.dns===dns&&r.proxy===proxy}}
      })
    }
  }
}
