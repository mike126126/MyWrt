import type { ApiClient } from './client'
import { ApiError } from './errors'
import { configPermissions, exactDeltas, uciValues, type UciSection, type UciDelta, type UciTransaction, type UciPlan } from './uci-transaction'
import { parseLeaseCandidates } from './reservations'
export type ConfigMode='black'|'mac'|'wan'|'dhcp'|'hostname'
const fields = (s: UciSection) => Object.fromEntries(Object.entries(s).filter(([k])=>!k.startsWith('.')))
const asList = (v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):typeof v==='string'?v.split(/\s+/).filter(Boolean):[]
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const sameFields=(a:Record<string,unknown>,b:Record<string,unknown>)=>equal(Object.entries(a).sort(),Object.entries(b).sort())
export function ipv4Dns(v:string):boolean{
  const p=v.split('.')
  return p.length===4 && p.every(x=>/^(0|[1-9][0-9]{0,2})$/.test(x)&&Number(x)<=255) && Number(p[0])>0 && Number(p[0])<224 && Number(p[0])!==127
}
export function validDuration(v:string):boolean{return /^[1-9][0-9]{0,3}[mhd]$/.test(v) && Number(v.slice(0,-1))*({m:1,h:60,d:1440}[v.slice(-1)]??0)<=43200 && Number(v.slice(0,-1))*({m:1,h:60,d:1440}[v.slice(-1)]??0)>=2}
const validTime=(v:string)=>/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v)
function managedRule(mac:string,start='',stop=''):Record<string,string>{
  const values:Record<string,string>={name:'MyWrt '+(start?'scheduled restriction ':'WAN pause ')+mac,src:'lan',dest:'wan',src_mac:mac,proto:'all',target:'REJECT'}
  if(start){values.start_time=start+':00';values.stop_time=stop+':00';values.utc_time='1'}
  return values
}
function parseRule(section:string,s:UciSection){
  const mac=String(s.src_mac??'').toUpperCase()
  const scheduled=section.startsWith('mywrt_schedule_')
  const start=typeof s.start_time==='string'?s.start_time.slice(0,5):''
  const stop=typeof s.stop_time==='string'?s.stop_time.slice(0,5):''
  const valid= /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) && s['.type']==='rule' &&
    section===(scheduled?'mywrt_schedule_':'mywrt_block_')+mac.replaceAll(':','').toLowerCase() &&
    (!scheduled || (validTime(start)&&validTime(stop)&&start<stop)) &&
    sameFields(fields(s),managedRule(mac,scheduled?start:'',scheduled?stop:''))
  return valid?{section,mac,start,stop,scheduled}:null
}
function standardZones(sections:Record<string,UciSection>):boolean{
  const zones=Object.values(sections).filter(s=>s['.type']==='zone')
  const lan=zones.filter(s=>s.name==='lan'),wan=zones.filter(s=>s.name==='wan')
  return lan.length===1 && wan.length===1 && asList(lan[0]?.network).includes('lan') && asList(wan[0]?.network).includes('wan')
}
function namedSection(v:string):boolean{return /^[A-Za-z0-9_]+$/.test(v)}
function uniqueSection(sections:Record<string,UciSection>,type:string,filter:(s:UciSection)=>boolean){
  const list=Object.entries(sections).filter(([k,s])=>namedSection(k)&&s['.type']===type&&filter(s))
  if(list.length!==1)throw new ApiError('unsupported','当前配置不符合此专用页面的标准结构')
  return list[0]!
}
function changePlan(config:'network'|'dhcp'|'system',section:string,before:UciSection,values:Record<string,string|string[]>,label:string):UciPlan{
  const expected:UciDelta[]=[]
  for(const [k,v] of Object.entries(values)){
    if(Array.isArray(v)){
      if(before[k]!==undefined)expected.push(['remove',section,k])
      for(const item of v)expected.push(['list-add',section,k,item])
    }else if(!equal(before[k],v)){
      if(Array.isArray(before[k]))throw new ApiError('unsupported','不覆盖非标准列表配置')
      expected.push(['set',section,k,v])
    }
  }
  if(!expected.length)throw new ApiError('invalid','没有配置变化')
  return {config,method:'set',args:{section,values},label,matches:raw=>exactDeltas(raw,config,expected),
    verify:sections=>sections[section]?.['.type']===before['.type']&&Object.entries(values).every(([k,v])=>equal(sections[section]?.[k],v))}
}
export function createNetworkConfigApi(client:ApiClient,tx:UciTransaction){
  const read=async(config:string)=>uciValues(await client.callRead('uci','get',{config}))
  async function restrictions(){
    const [sections,leases]=await Promise.all([read('firewall'),client.callRead('luci-rpc','getDHCPLeases',{family:4})])
    const rules=Object.entries(sections).map(([k,s])=>parseRule(k,s)).filter(r=>r!==null)
    return {supported:standardZones(sections),rules,candidates:parseLeaseCandidates(leases),canWrite:await configPermissions(client,'firewall',['add','delete'])}
  }
  async function restrict(macInput:string,start='',stop='',remove=false){
    return tx.run(async()=>{
      const mac=macInput.toUpperCase()
      const scheduled=Boolean(start||stop)
      if(!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) || (scheduled&&(!validTime(start)||!validTime(stop)||start>=stop)))throw new ApiError('invalid','MAC 或 UTC 时间范围无效')
      const section=(scheduled?'mywrt_schedule_':'mywrt_block_')+mac.replaceAll(':','').toLowerCase()
      const sections=await read('firewall')
      if(!standardZones(sections))throw new ApiError('unsupported','未检测到标准 LAN/WAN 防火墙区域')
      const values=managedRule(mac,start,stop)
      if(remove){
        const existing=sections[section]
        if(!existing||!parseRule(section,existing)||!sameFields(fields(existing),values))throw new ApiError('invalid','不移除其他规则')
      }else{
        if(Object.hasOwn(sections,section))throw new ApiError('invalid','规则已存在')
        const leases=parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))
        if(!leases.some(l=>l.mac===mac))throw new ApiError('invalid','当前有效租约不存在')
      }
      const options=Object.entries(values).map(([k,v])=>['set',section,k,v])
      return {config:'firewall',method:remove?'delete':'add',args:remove?{section}:{type:'rule',name:section,values},
        label:(remove?'移除 ':'新增 ')+(scheduled?'UTC 时段限制 ':'WAN 转发限制 ')+mac,
        matches:raw=>remove?exactDeltas(raw,'firewall',[['remove',section]]):
          ['set','add'].some(cmd=>exactDeltas(raw,'firewall',[[cmd,section,'rule'],...options])),
        verify:all=>remove?!Object.hasOwn(all,section):!!all[section]&&!!parseRule(section,all[section]!)&&sameFields(fields(all[section]!),values)}
    })
  }
  async function setting(mode:'wan'|'dhcp'|'hostname'){
    const config=mode==='wan'?'network':mode==='dhcp'?'dhcp':'system'
    const sections=await read(config)
    const [section,s]=mode==='wan'?uniqueSection(sections,'interface',s=>s['.name']==='wan'||s===sections.wan):
      mode==='dhcp'?uniqueSection(sections,'dhcp',s=>s.interface==='lan'):uniqueSection(sections,'system',()=>true)
    const supported=mode!=='wan'||s.proto==='dhcp'
    return {section,supported,canWrite:await configPermissions(client,config,['set']),value:mode==='wan'?asList(s.dns).join(', '):mode==='dhcp'?String(s.leasetime??''):String(s.hostname??''),peerDns:mode==='wan'&&s.peerdns!=='0'}
  }
  async function setSetting(mode:'wan'|'dhcp'|'hostname',input:string){
    return tx.run(async()=>{
      const config=mode==='wan'?'network':mode==='dhcp'?'dhcp':'system'
      const sections=await read(config)
      const [section,before]=mode==='wan'?uniqueSection(sections,'interface',s=>s===sections.wan):
        mode==='dhcp'?uniqueSection(sections,'dhcp',s=>s.interface==='lan'):uniqueSection(sections,'system',()=>true)
      if(mode==='wan'){
        if(before.proto!=='dhcp')throw new ApiError('unsupported','仅支持 DHCP WAN 的 IPv4 自定义 DNS')
        const dns=[...new Set(input.trim().split(/[\s,]+/).filter(Boolean))]
        if(!dns.length||dns.length>4||dns.some(x=>!ipv4Dns(x)))throw new ApiError('invalid','请输入 1 至 4 个合法 IPv4 DNS 地址')
        return changePlan(config,section,before,{peerdns:'0',dns},'WAN 自定义 DNS')
      }
      if(mode==='dhcp'){
        if(!validDuration(input))throw new ApiError('invalid','租期必须为 2 分钟至 30 天，例如 12h')
        return changePlan(config,section,before,{leasetime:input},'LAN DHCP 租期 '+input)
      }
      if(!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(input))throw new ApiError('invalid','主机名必须为 1 至 63 位字母、数字或中划线')
      return changePlan(config,section,before,{hostname:input},'系统主机名 '+input)
    })
  }
  return {restrictions,restrict,setting,setSetting}
}
