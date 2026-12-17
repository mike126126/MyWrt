import type { ApiClient } from './client'
import { ApiError } from './errors'
import { configPermissions, exactDeltas, uciValues, type UciSection, type UciDelta, type UciTransaction, type UciPlan } from './uci-transaction'
import { parseLeaseCandidates } from './reservations'
export type ConfigMode='black'|'mac'|'wan'|'dhcp'|'hostname'|'pool'|'ports'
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
export const FIREWALL_DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'] as const
const allDays=[0,1,2,3,4,5,6] as const
export function restrictionDays(days:readonly number[]){
  if(!Array.isArray(days)||!days.length||days.length>7||new Set(days).size!==days.length||days.some(v=>!Number.isInteger(v)||v<0||v>6))throw new ApiError('invalid','请选择有效且不重复的星期')
  return [...days].sort((a,b)=>a-b)
}
function ruleSection(mac:string,start:string,stop:string,days:readonly number[],multi:boolean){
  const id=mac.replaceAll(':','').toLowerCase()
  return start?(multi?'mywrt_schedule_'+id+'_'+start.replace(':','')+'_'+stop.replace(':','')+'_'+days.join(''):'mywrt_schedule_'+id):'mywrt_block_'+id
}
function managedRule(mac:string,start='',stop='',days:readonly number[]=allDays):Record<string,string>{
  const values:Record<string,string>={name:'MyWrt '+(start?'scheduled restriction ':'WAN pause ')+mac,src:'lan',dest:'wan',src_mac:mac,proto:'all',target:'REJECT'}
  if(start){values.start_time=start+':00';values.stop_time=stop+':00';values.utc_time='1';if(days.length!==7)values.weekdays=days.map(d=>FIREWALL_DAYS[d]).join(' ')}
  return values
}
function parseRule(section:string,s:UciSection){
  const mac=String(s.src_mac??'').toUpperCase()
  const scheduled=section.startsWith('mywrt_schedule_')
  const start=typeof s.start_time==='string'?s.start_time.slice(0,5):''
  const stop=typeof s.stop_time==='string'?s.stop_time.slice(0,5):''
  let days:number[]
  try{days=s.weekdays===undefined?[...allDays]:restrictionDays(typeof s.weekdays==='string'?s.weekdays.split(' ').map(v=>FIREWALL_DAYS.findIndex(d=>d===v)):[])}catch{return null}
  const multi=scheduled&&section!==ruleSection(mac,start,stop,days,false)
  const valid= /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) && s['.type']==='rule' &&
    section===ruleSection(mac,start,stop,days,multi) &&
    (!scheduled || (validTime(start)&&validTime(stop)&&start<stop)) &&
    sameFields(fields(s),managedRule(mac,scheduled?start:'',scheduled?stop:'',days))
  return valid?{section,mac,start,stop,scheduled,days,multi}:null
}
export function isolationSpec(macInput:string,device:string){
  const mac=macInput.toUpperCase()
  if(!/^[0-9A-F][02468ACE](:[0-9A-F]{2}){5}$/.test(mac)||mac==='00:00:00:00:00:00'||! /^[A-Za-z0-9][A-Za-z0-9_.-]{0,14}$/.test(device))throw new ApiError('invalid','无效设备 MAC 或 LAN 接口')
  const id=mac.replaceAll(':','').toLowerCase()
  return {mac,device,section:'mywrt_iso_'+id,values:{type:'nftables',position:'table-pre',path:'/etc/mywrt-isolation/iso_'+id+'_'+device+'.nft',enabled:'1'}}
}
function isolationRow(section:string,s:UciSection){
  const m=String(s.path??'').match(/^\/etc\/mywrt-isolation\/iso_([a-f0-9]{12})_([A-Za-z0-9][A-Za-z0-9_.-]{0,14})\.nft$/)
  if(!m||s['.type']!=='include')return null
  try{const row=isolationSpec(m[1]!.match(/../g)!.join(':'),m[2]!);return row.section===section&&sameFields(fields(s),row.values)?row:null}catch{return null}
}
function standardZones(sections:Record<string,UciSection>):boolean{
  const zones=Object.values(sections).filter(s=>s['.type']==='zone')
  const lan=zones.filter(s=>s.name==='lan'),wan=zones.filter(s=>s.name==='wan')
  return lan.length===1 && wan.length===1 && asList(lan[0]?.network).includes('lan') && asList(wan[0]?.network).includes('wan')
}
function ipv4Number(v:string):number|null {
  const p=v.split('.')
  if(p.length!==4||p.some(x=>!/^(0|[1-9][0-9]{0,2})$/.test(x)||Number(x)>255))return null
  return p.reduce((n,x)=>n*256+Number(x),0)
}
export interface LanSubnet { base:number; size:number; gateway:number; address:string; prefix:number }
export function parseLanSubnet(s:UciSection|undefined):LanSubnet|null {
  if(!s||s['.type']!=='interface'||s.proto!=='static')return null
  const addresses=asList(s.ipaddr)
  if(addresses.length!==1)return null
  const parts=addresses[0]!.split('/')
  if(parts.length>2||(parts.length===2&&!/^\d{1,2}$/.test(parts[1]??'')))return null
  const [address,embedded]=parts
  const gateway=ipv4Number(address??'')
  if(gateway===null||!ipv4Dns(address??''))return null
  const mask=typeof s.netmask==='string'?ipv4Number(s.netmask):null
  const maskBits=mask===null?'':mask.toString(2).padStart(32,'0')
  if(mask!==null&&!/^1*0*$/.test(maskBits))return null
  const prefix=embedded!==undefined&&/^\d{1,2}$/.test(embedded)?Number(embedded):mask===null?NaN:maskBits.replace(/0+$/,'').length
  if(!Number.isInteger(prefix)||prefix<16||prefix>30||(mask!==null&&prefix!==maskBits.replace(/0+$/,'').length))return null
  const size=2**(32-prefix),base=Math.floor(gateway/size)*size
  if(gateway<=base||gateway>=base+size-1)return null
  return {base,size,gateway,address:address!,prefix}
}
export function validPool(subnet:LanSubnet,start:number,limit:number,activeIps:string[]):boolean{
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(limit)||start<1||limit<1||limit>4096||start+limit>subnet.size-1)return false
  const first=subnet.base+start,last=first+limit-1
  if(subnet.gateway>=first&&subnet.gateway<=last)return false
  return activeIps.every(ip=>{const n=ipv4Number(ip);return n!==null&&(n<=subnet.base||n>=subnet.base+subnet.size-1||(n>=first&&n<=last))})
}
const isPort=(p:number)=>Number.isSafeInteger(p)&&p>=1&&p<=65535
function portMatches(value:unknown,port:number):boolean{
  const tokens=asList(value)
  if(!tokens.length)return true
  return tokens.some(t=>{
    const m=t.match(/^(\d{1,5})(?:[-:](\d{1,5}))?$/)
    if(!m)return true // unknown/negated/wildcard means fail closed
    const lo=Number(m[1]),hi=Number(m[2]??m[1])
    return !isPort(lo)||!isPort(hi)||hi<lo||(lo<=port&&port<=hi)
  })
}
function portProtocol(s:UciSection,proto:'tcp'|'udp'):boolean{
  const p=asList(s.proto).map(x=>x.toLowerCase())
  if(!p.length)return true
  const known=['tcp','udp','tcpudp','all','any','icmp','ipv6-icmp','icmpv6','esp','ah','gre','igmp']
  return p.some(x=>!known.includes(x)||x===proto||['tcpudp','all','any'].includes(x))
}
export function portConflict(sections:Record<string,UciSection>,proto:'tcp'|'udp',port:number):boolean{
  return Object.values(sections).some(s=>{
    if(s.enabled==='0'||s.family==='ipv6'||!portProtocol(s,proto))return false
    if(s['.type']==='redirect'&&(s.src==='wan'||s.src==='*'||s.src===undefined))return portMatches(s.src_dport,port)
    if(s['.type']==='rule'&&s.target==='ACCEPT'&&(s.src==='wan'||s.src==='*')&&!s.dest)return portMatches(s.dest_port,port)
    return false
  })
}
function forwardValues(proto:'tcp'|'udp',external:number,ip:string,internal:number):Record<string,string>{
  return {name:'MyWrt '+proto.toUpperCase()+' '+external,src:'wan',dest:'lan',family:'ipv4',proto,src_dport:String(external),dest_ip:ip,dest_port:String(internal),target:'DNAT'}
}
export function parseForward(section:string,s:UciSection){
  const proto=s.proto,external=Number(s.src_dport),internal=Number(s.dest_port),ip=String(s.dest_ip??'')
  const managed=s['.type']==='redirect'&&(proto==='tcp'||proto==='udp')&&isPort(external)&&external>=1024&&isPort(internal)&&ipv4Dns(ip)&&
    section==='mywrt_dnat_'+proto+'_'+external&&sameFields(fields(s),forwardValues(proto,external,ip,internal))
  return {section,name:String(s.name??section),proto:String(s.proto??''),external:String(s.src_dport??'任意'),internal:String(s.dest_port??''),ip,managed}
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
  async function isolation(){
    const [sections,leases,interfaces,cap]=await Promise.all([read('firewall'),client.callRead('luci-rpc','getDHCPLeases',{family:4}),client.callRead<{interface?:{interface?:string;l3_device?:string}[]}>('network.interface','dump'),client.callRead<{ok?:unknown}>('mywrt.isolation','capabilities')])
    const device=interfaces.interface?.find(i=>i.interface==='lan')?.l3_device??''
    const defaults=Object.values(sections).filter(s=>s['.type']==='defaults')
    const safe=cap.ok===true&&standardZones(sections)&&defaults.length===1&&['flow_offloading','flow_offloading_hw'].every(k=>defaults[0]?.[k]===undefined||defaults[0]?.[k]==='0')&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,14}$/.test(device)
    const rows=Object.entries(sections).map(([k,s])=>isolationRow(k,s)).filter(r=>r!==null).slice(0,128)
    const status=await Promise.all(rows.map(async row=>{
      try{const r=await client.callRead<{ok?:unknown;file_valid?:unknown;chain_present?:unknown;rule_valid?:unknown}>('mywrt.isolation','probe',{mac:row.mac,device:row.device});return {...row,valid:r.ok===true&&r.file_valid===true,present:r.ok===true&&r.chain_present===true&&r.rule_valid===true}}catch{return {...row,valid:false,present:false}}
    }))
    return {device,rows:status,candidates:parseLeaseCandidates(leases),safe,canWrite:await configPermissions(client,'firewall',['add','delete'])&&await client.checkAccess('ubus','mywrt.isolation','stage')}
  }
  async function setIsolation(mac:string,device:string,remove=false){
    return tx.run(async()=>{
      const row=isolationSpec(mac,device),all=await read('firewall')
      const verifyRuntime=async()=>{const p=await client.callRead<{ok?:unknown;file_valid?:unknown;chain_present?:unknown;rule_valid?:unknown}>('mywrt.isolation','probe',{mac:row.mac,device:row.device});return p.ok===true&&(remove?p.chain_present===false:p.file_valid===true&&p.chain_present===true&&p.rule_valid===true)}
      if(remove){
        if(!all[row.section]||!isolationRow(row.section,all[row.section]!))throw new ApiError('invalid','仅移除 MyWrt 独立隔离规则')
        return {config:'firewall',method:'delete',args:{section:row.section},label:'解除设备网关隔离 '+row.mac,verifyRuntime,matches:raw=>exactDeltas(raw,'firewall',[['remove',row.section]]),verify:rows=>!Object.hasOwn(rows,row.section)}
      }
      const current=await isolation()
      if(!current.safe||!current.canWrite||current.device!==device||!current.candidates.some(r=>r.mac===row.mac)||Object.hasOwn(all,row.section))throw new ApiError('unsupported','需标准 firewall4、关闭流量卸载及有效 LAN 租约')
      const staged=await client.callWrite<{ok?:unknown}>('mywrt.isolation','stage',{mac:row.mac,device:row.device},{timeout:15000})
      if(staged.ok!==true)throw new ApiError('invalid','内核规则语法或隔离文件校验失败')
      return {config:'firewall',method:'add',args:{type:'include',name:row.section,values:row.values},label:'隔离设备网关 IP 流量 '+row.mac,verifyRuntime,
        matches:raw=>['set','add'].some(cmd=>exactDeltas(raw,'firewall',[[cmd,row.section,'include'],...Object.entries(row.values).map(([k,v])=>['set',row.section,k,v])])),
        verify:rows=>!!rows[row.section]&&!!isolationRow(row.section,rows[row.section]!)}
    })
  }
  async function restrictions(){
    const [sections,leases]=await Promise.all([read('firewall'),client.callRead('luci-rpc','getDHCPLeases',{family:4})])
    const rules=Object.entries(sections).map(([k,s])=>parseRule(k,s)).filter(r=>r!==null)
    return {supported:standardZones(sections),rules,candidates:parseLeaseCandidates(leases),canWrite:await configPermissions(client,'firewall',['add','delete'])}
  }
  async function restrict(macInput:string,start='',stop='',remove=false,weekdays:readonly number[]=allDays,existingSection?:string){
    return tx.run(async()=>{
      const mac=macInput.toUpperCase()
      const scheduled=Boolean(start||stop)
      if(!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) || (scheduled&&(!validTime(start)||!validTime(stop)||start>=stop)))throw new ApiError('invalid','MAC 或 UTC 时间范围无效')
      const days=scheduled?restrictionDays(weekdays):[...allDays]
      const section=existingSection??ruleSection(mac,start,stop,days,scheduled)
      if(section!==ruleSection(mac,start,stop,days,true)&&section!==ruleSection(mac,start,stop,days,false))throw new ApiError('invalid','规则标识不匹配')
      const sections=await read('firewall')
      if(!standardZones(sections))throw new ApiError('unsupported','未检测到标准 LAN/WAN 防火墙区域')
      const values=managedRule(mac,start,stop,days)
      if(remove){
        const existing=sections[section]
        if(!existing||!parseRule(section,existing)||!sameFields(fields(existing),values))throw new ApiError('invalid','不移除其他规则')
      }else{
        if(Object.hasOwn(sections,section))throw new ApiError('invalid','规则已存在')
        if(scheduled){const existing=Object.entries(sections).map(([k,s])=>parseRule(k,s)).filter(r=>r?.scheduled&&r.mac===mac);if(existing.length>=14)throw new ApiError('invalid','每台设备最多 14 个时段');if(existing.some(r=>r&&r.start===start&&r.stop===stop&&JSON.stringify(r.days)===JSON.stringify(days)))throw new ApiError('invalid','已有相同时间段')}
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
    return {section,supported,canWrite:await configPermissions(client,config,mode==='wan'?['set','delete']:['set']),value:mode==='wan'?asList(s.dns).join(', '):mode==='dhcp'?String(s.leasetime??''):String(s.hostname??''),peerDns:mode==='wan'&&s.peerdns!=='0'}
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
  async function resetWanDns(){
    return tx.run(async()=>{
      const sections=await read('network'),before=sections.wan
      if(!before||before['.type']!=='interface'||before.proto!=='dhcp')
        throw new ApiError('unsupported','仅支持标准 DHCP WAN 自动 DNS')
      const options=['dns','peerdns'].filter(k=>Object.hasOwn(before,k))
      if(!options.length)throw new ApiError('invalid','已经是默认自动 DNS 配置')
      return {config:'network',method:'delete',args:{section:'wan',options},
        label:'WAN 恢复默认自动 DNS',
        matches:raw=>exactDeltas(raw,'network',options.map(k=>['remove','wan',k])),
        verify:all=>!!all.wan&&all.wan.proto==='dhcp'&&options.every(k=>!Object.hasOwn(all.wan!,k))}
    })
  }
  async function pool(){
    const [network,dhcp,leases]=await Promise.all([read('network'),read('dhcp'),client.callRead('luci-rpc','getDHCPLeases',{family:4})])
    const subnet=parseLanSubnet(network.lan)
    const [section,s]=uniqueSection(dhcp,'dhcp',v=>v.interface==='lan')
    return {section,subnet,start:String(s.start??''),limit:String(s.limit??''),leaseCount:parseLeaseCandidates(leases).length,
      supported:!!subnet&&s.ignore!=='1'&&s.dynamicdhcp!=='0'&&s.start!==undefined&&s.limit!==undefined,
      canWrite:await configPermissions(client,'dhcp',['set'])}
  }
  async function setPool(startInput:string,limitInput:string){
    return tx.run(async()=>{
      if(!/^\d{1,5}$/.test(startInput)||!/^\d{1,5}$/.test(limitInput))throw new ApiError('invalid','请输入有效地址池偏移与数量')
      const [network,dhcp,leases]=await Promise.all([read('network'),read('dhcp'),client.callRead('luci-rpc','getDHCPLeases',{family:4})])
      const subnet=parseLanSubnet(network.lan)
      const [section,s]=uniqueSection(dhcp,'dhcp',v=>v.interface==='lan')
      const rawLeases=(leases as {dhcp_leases?:unknown})?.dhcp_leases
      if(!Array.isArray(rawLeases))throw new ApiError('invalid','无法核对当前 DHCP 租约')
      // Ambiguous/expired records may still have an address in use. Check all
      // valid addresses in the LAN rather than silently discarding duplicates.
      const ips=rawLeases.flatMap(l=>l&&typeof l.ipaddr==='string'&&ipv4Number(l.ipaddr)!==null?[l.ipaddr]:[])
      const start=Number(startInput),limit=Number(limitInput)
      if(!subnet||s.ignore==='1'||s.dynamicdhcp==='0'||!validPool(subnet,start,limit,ips))throw new ApiError('invalid','地址池必须位于当前 LAN 子网、避开网关并保留现有租约地址')
      return changePlan('dhcp',section,s,{start:String(start),limit:String(limit)},'LAN DHCP 地址池 '+start+' / '+limit)
    })
  }
  async function ports(){
    const [firewall,network,leases]=await Promise.all([read('firewall'),read('network'),client.callRead('luci-rpc','getDHCPLeases',{family:4})])
    const subnet=parseLanSubnet(network.lan)
    const candidates=subnet?parseLeaseCandidates(leases).filter(l=>{
      const ip=ipv4Number(l.ip);return ip!==null&&ip>subnet.base&&ip<subnet.base+subnet.size-1&&ip!==subnet.gateway
    }):[]
    return {supported:standardZones(firewall)&&!!subnet,canWrite:await configPermissions(client,'firewall',['add','delete']),
      entries:Object.entries(firewall).filter(([,s])=>s['.type']==='redirect').map(([k,s])=>parseForward(k,s)),candidates}
  }
  async function setForward(proto:'tcp'|'udp',external:number,ip:string,internal:number,remove=false){
    return tx.run(async()=>{
      if((proto!=='tcp'&&proto!=='udp')||!isPort(external)||external<1024||!isPort(internal)||!ipv4Dns(ip))throw new ApiError('invalid','仅支持 TCP/UDP、外部端口 1024–65535 与合法目标')
      const section='mywrt_dnat_'+proto+'_'+external
      const [all,network]=await Promise.all([read('firewall'),read('network')])
      const subnet=parseLanSubnet(network.lan)
      if(!standardZones(all)||!subnet)throw new ApiError('unsupported','非标准 LAN/WAN 区域或静态 LAN 子网')
      const values=forwardValues(proto,external,ip,internal)
      if(remove){
        if(!all[section]||!parseForward(section,all[section]!).managed||!sameFields(fields(all[section]!),values))throw new ApiError('invalid','仅允许移除 MyWrt 创建且未被外部修改的转发')
      }else{
        const n=ipv4Number(ip)
        if(n===null||n<=subnet.base||n>=subnet.base+subnet.size-1||n===subnet.gateway)throw new ApiError('invalid','目标不是当前 LAN 内部设备')
        const leases=parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))
        if(!leases.some(l=>l.ip===ip))throw new ApiError('invalid','目标设备没有唯一有效租约')
        if(Object.hasOwn(all,section)||portConflict(all,proto,external))throw new ApiError('invalid','外部端口存在冲突或无法安全判断')
      }
      const options=Object.entries(values).map(([k,v])=>['set',section,k,v])
      return {config:'firewall',method:remove?'delete':'add',args:remove?{section}:{type:'redirect',name:section,values},
        label:(remove?'移除':'新增')+' '+proto.toUpperCase()+' WAN:'+external+' → '+ip+':'+internal,
        matches:raw=>remove?exactDeltas(raw,'firewall',[['remove',section]]):['set','add'].some(cmd=>exactDeltas(raw,'firewall',[[cmd,section,'redirect'],...options])),
        verify:sections=>remove?!Object.hasOwn(sections,section):!!sections[section]&&parseForward(section,sections[section]!).managed&&sameFields(fields(sections[section]!),values)}
    })
  }
  return {isolation,setIsolation,restrictions,restrict,setting,setSetting,resetWanDns,pool,setPool,ports,setForward}
}
