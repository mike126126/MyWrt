import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,uciValues,type UciTransaction,type UciSection,type UciPlan,type UciBatchEdit,scalarBatchPlan} from './uci-transaction'
import {parseLanSubnet,ipv4Dns,validPool,parseForward} from './network-config'
import {parseLeaseCandidates,parseReservations} from './reservations'
import {validFwxMac} from './fwx-control'
export type RoutingMode='ipv6'|'route'|'firewall'|'acl'|'fastnat'|'wan'|'lan'
const str=(v:unknown)=>typeof v==='string'?v:''
const list=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):typeof v==='string'?[v]:[]
const named=(v:string)=>/^[A-Za-z0-9_]{1,64}$/.test(v)
const number=(v:string)=>ipv4Dns(v)?v.split('.').reduce((n,x)=>n*256+Number(x),0):null
const toIp=(v:number)=>[24,16,8,0].map(n=>Math.floor(v/2**n)%256).join('.')
export function ipv4Network(input:string){
  const parts=input.split('/')
  if(parts.length!==2||!/^\d{1,2}$/.test(parts[1]??''))return null
  const p=Number(parts[1]),n=number(parts[0]??'')
  if(n===null||p<1||p>32)return null
  const size=2**(32-p),base=Math.floor(n/size)*size
  return n===base?{base,size,target:toIp(base)+'/'+p}:null
}
export function subnetReferences(value:unknown,subnet:NonNullable<ReturnType<typeof parseLanSubnet>>):boolean{
  if(Array.isArray(value))return value.some(v=>subnetReferences(v,subnet))
  if(value&&typeof value==='object')return Object.entries(value).some(([k,v])=>!k.startsWith('.')&&subnetReferences(v,subnet))
  if(typeof value!=='string')return false
  for(const m of value.matchAll(/(?:^|[^0-9.])(\d{1,3}(?:\.\d{1,3}){3})(?![0-9.])/g)){
    const n=number(m[1]!)
    if(n!==null&&n>=subnet.base&&n<subnet.base+subnet.size)return true
  }
  return false
}
export function mapSubnetHost(value:string,old:NonNullable<ReturnType<typeof parseLanSubnet>>,next:NonNullable<ReturnType<typeof parseLanSubnet>>){
  const ip=number(value)
  if(ip===null||ip<=old.base||ip>=old.base+old.size-1||ip===old.gateway)return null
  const mapped=next.base+ip-old.base
  return mapped>next.base&&mapped<next.base+next.size-1&&mapped!==next.gateway?toIp(mapped):null
}
function privateSubnet(sub:NonNullable<ReturnType<typeof parseLanSubnet>>){
  return [[167772160,16777216],[2886729728,1048576],[3232235520,65536]].some(([base,size])=>sub.base>=base!&&sub.base+sub.size<=base!+size!)
}
export function validWanStatic(address:string,mask:string,gateway:string,lan:ReturnType<typeof parseLanSubnet>){
  const s=parseLanSubnet({'.type':'interface',proto:'static',ipaddr:address,netmask:mask})
  const gw=number(gateway)
  return !!s&&!!lan&&gw!==null&&gw>s.base&&gw<s.base+s.size-1&&gw!==s.gateway&&
    (s.base+s.size<=lan.base||lan.base+lan.size<=s.base)
}
const fields=(s:UciSection)=>Object.keys(s).filter(k=>!k.startsWith('.')).sort()
function scalarPlan(config:'network'|'firewall',section:string,old:UciSection,values:Record<string,string>,label:string):UciPlan{
  const delta=Object.entries(values).filter(([k,v])=>old[k]!==v)
  if(!delta.length||delta.some(([k])=>old[k]!==undefined&&typeof old[k]!=='string'))throw new ApiError('invalid','没有有效变化或原配置格式不支持')
  return {config,method:'set',args:{section,values:Object.fromEntries(delta)},label,
    matches:raw=>exactDeltas(raw,config,delta.map(([k,v])=>['set',section,k,v])),
    verify:rows=>rows[section]?.['.type']===old['.type']&&Object.entries(values).every(([k,v])=>rows[section]?.[k]===v)}
}
function routeRow(section:string,s:UciSection){
  const iface=str(s.interface),target=str(s.target),gateway=str(s.gateway),metric=str(s.metric)
  return {section,iface,target,gateway,metric,managed:/^mywrt_route_[0-9a-f]{16}$/.test(section)&&s['.type']==='route'&&
    fields(s).join(',')==='gateway,interface,metric,target'&&!!ipv4Network(target)&&!!number(gateway)&&/^\d{1,4}$/.test(metric)}
}
function standardWan(s:UciSection|undefined):boolean{
  return !!s&&s['.type']==='interface'&&['dhcp','static','pppoe'].includes(str(s.proto))&&!!str(s.device)&&
    fields(s).every(k=>['proto','device','ipaddr','netmask','gateway','peerdns','dns','metric','ipv6','username','password','keepalive','mtu'].includes(k))&&
    ['ipaddr','netmask','gateway','username','password'].every(k=>s[k]===undefined||typeof s[k]==='string')
}
export const validPppoeCredential=(v:string)=>v.length>0&&new TextEncoder().encode(v).length<=128&&!/[\x00-\x1f\x7f]/.test(v)
export function zoneForwardChoice(s:UciSection,section:string){
  return named(section)&&s['.type']==='zone'&&['lan','guest'].includes(str(s.name))&&list(s.network).length===1&&list(s.network)[0]===s.name&&['ACCEPT','REJECT','DROP'].includes(str(s.forward))
}
function restrictedRule(section:string,s:UciSection){
  const mac=str(s.src_mac),proto=str(s.proto),port=str(s.dest_port)
  return /^mywrt_acl_[0-9a-f]{12}_(tcp|udp)_\d{1,5}$/.test(section)&&s['.type']==='rule'&&validFwxMac(mac)&&['tcp','udp'].includes(proto)&&/^\d{1,5}$/.test(port)&&Number(port)>0&&Number(port)<=65535&&
    section==='mywrt_acl_'+mac.replaceAll(':','').toLowerCase()+'_'+proto+'_'+port&&s.name==='MyWrt '+proto.toUpperCase()+' restriction '+mac+':'+port&&s.src==='lan'&&s.dest==='wan'&&s.target==='REJECT'&&fields(s).join(',')==='dest,dest_port,name,proto,src,src_mac,target'
}
export function ipv6Address(value:string){
  if(!value.includes(':')||! /^[0-9a-fA-F:]{2,39}$/.test(value))return false
  try{const u=new URL('http://['+value+']/');return u.hostname.startsWith('[')&&u.hostname.endsWith(']')}catch{return false}
}
export function ipv6DnsList(input:string){
  const rows=input.trim().split(/\s+/).filter(Boolean)
  if(rows.length>4||new Set(rows.map(r=>r.toLowerCase())).size!==rows.length||rows.some(r=>!ipv6Address(r)||r==='::'||/^ff/i.test(r)))throw new ApiError('invalid','请输入最多四个有效 IPv6 DNS 地址')
  return rows
}
function v6Config(all:Record<string,UciSection>){
  const lan=all.lan,wan6=all.wan6
  return {lanSupported:lan?.['.type']==='interface'&&lan.proto==='static'&&(lan.ip6assign===undefined||/^\d{1,3}$/.test(str(lan.ip6assign))),
    wanSupported:wan6?.['.type']==='interface'&&wan6.proto==='dhcpv6'&&(wan6.reqprefix===undefined||/^(auto|no|\d{1,3})$/.test(str(wan6.reqprefix))),
    lanPrefix:str(lan?.ip6assign),wanPrefix:str(wan6?.reqprefix),wanAddress:str(wan6?.reqaddress),wanPeerDns:str(wan6?.peerdns),wanDns:list(wan6?.dns),dnsSupported:wan6?.['.type']==='interface'&&wan6.proto==='dhcpv6'&&(wan6.dns===undefined||Array.isArray(wan6.dns)&&wan6.dns.every(v=>typeof v==='string'&&ipv6Address(v)))&&(wan6.peerdns===undefined||['0','1'].includes(str(wan6.peerdns)))}
}
export function createRoutingApi(client:ApiClient,tx:UciTransaction){
  const read=async(config:string)=>uciValues(await client.callRead('uci','get',{config}))
  const pppoeAvailable=async()=>{
    const r=await client.callRead<{packages?:{name?:string}[]}>('mywrt','packages')
    return Array.isArray(r.packages)&&r.packages.some(p=>p.name==='ppp-mod-pppoe')
  }
  const lanContext=async()=>{
    const [network,dhcp,leases,interfaces]=await Promise.all([read('network'),read('dhcp'),client.callRead<{dhcp_leases?:{ipaddr?:unknown}[]}>('luci-rpc','getDHCPLeases',{family:4}),client.callRead<{interface?:{interface?:string;'ipv4-address'?:{address?:unknown;mask?:unknown}[]}[]}>('network.interface','dump')])
    const s=network.lan,sub=parseLanSubnet(s)
    const pools=Object.values(dhcp).filter(x=>x['.type']==='dhcp'&&x.interface==='lan')
    if(!s||!sub||pools.length!==1||!Array.isArray(leases.dhcp_leases)||!Array.isArray(interfaces.interface))throw new ApiError('unsupported','无法核对 LAN 子网、DHCP 及接口状态')
    return {network,dhcp,leases:leases.dhcp_leases,interfaces:interfaces.interface,s,sub,pool:pools[0]!}
  }
  async function migrationContext(address:string,prefix:number){
    const x=await lanContext(),blockers:string[]=[]
    if(!Number.isInteger(prefix)||prefix<16||prefix>30)throw new ApiError('invalid','前缀须为 16–30')
    const mask=toIp(2**32-2**(32-prefix)),next=parseLanSubnet({'.type':'interface',proto:'static',ipaddr:address,netmask:mask})
    if(!next)throw new ApiError('invalid','LAN 地址无效')
    const same=next.base===x.sub.base&&next.size===x.sub.size
    if(typeof x.s.ipaddr!=='string'||x.s.ipaddr.includes('/')||typeof x.s.netmask!=='string')blockers.push('LAN 地址不是标准独立地址及掩码')
    if(!privateSubnet(next))blockers.push('目标必须在 RFC1918 私有地址范围')
    if(x.pool.ignore==='1'||x.pool.dynamicdhcp==='0'||!validPool(next,Number(x.pool.start),Number(x.pool.limit),[]))blockers.push('现有 DHCP 地址池不适配')
    const conflicting:string[]=[]
    for(const i of x.interfaces){if(i.interface==='lan')continue;for(const a of i['ipv4-address']??[]){
      if(typeof a.address!=='string'||typeof a.mask!=='number'||!Number.isInteger(a.mask)||a.mask<0||a.mask>32){conflicting.push(i.interface??'未知接口');continue}
      const n=number(a.address),size=2**(32-a.mask)
      if(n===null||next.base<Math.floor(n/size)*size+size&&Math.floor(n/size)*size<next.base+next.size)conflicting.push(i.interface??'未知接口')
    }}
    if(conflicting.length)blockers.push('与其他活动接口重叠或无法核对')
    const firewall=await read('firewall')
    const reservations=Object.values(x.dhcp).filter(s=>s['.type']==='host'&&s.ip!==undefined).length
    const routes=Object.values(x.network).filter(s=>s['.type']==='route'||s['.type']==='route6').length
    const edits:UciBatchEdit[]=[],mapped=new Map<string,string>(),mappedSections=new Set<string>(),seen=new Set<string>()
    const reservationsRows=parseReservations({values:x.dhcp})
    for(const r of reservationsRows){
      if(!r.managed||!r.ip)continue
      const ip=mapSubnetHost(r.ip,x.sub,next)
      if(!ip||seen.has(ip)){blockers.push('静态保留目标地址冲突或无法保留主机偏移');continue}
      seen.add(ip);mapped.set(r.ip,ip);mappedSections.add('dhcp/'+r.section)
      if(ip!==r.ip)edits.push({config:'dhcp',section:r.section,type:'host',before:{ip:r.ip},values:{ip}})
    }
    for(const [section,s] of Object.entries(firewall)){
      const f=parseForward(section,s),ip=mapped.get(f.ip)
      if(!f.managed||!ip)continue
      mappedSections.add('firewall/'+section)
      if(ip!==f.ip)edits.push({config:'firewall',section,type:'redirect',before:{dest_ip:f.ip},values:{dest_ip:ip}})
    }
    const dependencies=[
      ...Object.entries(x.network).filter(([k,s])=>k!=='lan'&&(subnetReferences(s,x.sub)||s['.type']==='route'&&s.interface==='lan')).map(([k])=>'network/'+k),
      ...Object.entries(x.dhcp).filter(([,s])=>subnetReferences(s,x.sub)).map(([k])=>'dhcp/'+k),
      ...Object.entries(firewall).filter(([,s])=>subnetReferences(s,x.sub)).map(([k])=>'firewall/'+k)
    ]
    const unresolved=dependencies.filter(p=>!mappedSections.has(p))
    if(unresolved.length||reservations!==reservationsRows.filter(r=>mappedSections.has('dhcp/'+r.section)).length||routes)blockers.push('存在未知静态保留、路由或旧子网配置引用，不能自动迁移')
    if(edits.length>63)blockers.push('依赖迁移条目超出安全上限')
    // Static reservations may be outside the dynamic pool; mapping already
    // rejects gateway, network, broadcast and duplicate reservation addresses.
    const pkg=await client.callRead<{packages?:{name?:string}[]}>('mywrt','packages')
    if(!Array.isArray(pkg.packages)||pkg.packages.some(p=>typeof p.name==='string'&&/^(nikki|mihomo|tailscale|fwx|open-app-filter|luci-app-(nikki|tailscale|oaf|fwx|openclash|passwall|sing-box))/.test(p.name)))blockers.push('存在网络代理、VPN 或行为管理插件，需原生迁移并核对依赖')
    const host=typeof location==='undefined'?'':location.hostname
    const stable=x.interfaces.some(i=>i.interface!=='lan'&&i['ipv4-address']?.some(a=>a.address===host))
    if(!stable)blockers.push('须从其他不变的接口 IPv4 地址直接管理，以便确认回滚')
    const hints=await client.callRead<Record<string,{ipaddrs?:unknown}>>('luci-rpc','getHostHints')
    if(!hints||typeof hints!=='object'||Array.isArray(hints)||Object.values(hints).some(h=>Array.isArray(h?.ipaddrs)&&h.ipaddrs.includes(address)))blockers.push('新管理地址已被设备使用或无法核对')
    return {x,next,mask,same,conflicting:[...new Set(conflicting)],reservations,routes,dependencies,blockers,stable,edits}
  }
  return {
    async lan(){
      const x=await lanContext()
      return {address:x.sub.address,prefix:x.sub.prefix,canWrite:await configPermissions(client,'network',['set'])}
    },
    async lanMigrationCheck(address:string,prefix:number){
      const m=await migrationContext(address,prefix)
      return {subnet:toIp(m.next.base)+'/'+prefix,same:m.same,conflicting:m.conflicting,reservations:m.reservations,routes:m.routes,leases:m.x.leases.length,poolFits:validPool(m.next,Number(m.x.pool.start),Number(m.x.pool.limit),[]),dependencies:m.dependencies.slice(0,100),blockers:m.blockers,changes:m.edits.map(e=>({section:e.config+'/'+e.section,before:Object.values(e.before)[0],after:Object.values(e.values)[0]})),canApply:!m.same&&!m.blockers.length&&await configPermissions(client,'network',['set'])&&(await Promise.all([...new Set(m.edits.map(e=>e.config))].map(config=>configPermissions(client,config,['set'])))).every(Boolean)}
    },
    async migrateLan(beforeAddress:string,beforePrefix:number,address:string,prefix:number,reviewed:{section:string;before?:string;after?:string}[]=[]){
      return tx.run(async()=>{
        const m=await migrationContext(address,prefix)
        if(m.x.sub.address!==beforeAddress||m.x.sub.prefix!==beforePrefix||m.same||m.blockers.length)throw new ApiError('unsupported','迁移预检未通过或配置已变化，使用原生迁移')
        const changes=m.edits.map(e=>({section:e.config+'/'+e.section,before:Object.values(e.before)[0],after:Object.values(e.values)[0]}))
        if(JSON.stringify(changes)!==JSON.stringify(reviewed))throw new ApiError('invalid','迁移依赖已变化，请重新预检')
        if(!m.edits.length)return scalarPlan('network','lan',m.x.s,{ipaddr:address,netmask:m.mask},'LAN 子网迁移 '+address+'/'+prefix)
        const before:Record<string,string>={},values:Record<string,string>={}
        for(const [k,v] of Object.entries({ipaddr:address,netmask:m.mask})){if(m.x.s[k]!==v){before[k]=String(m.x.s[k]);values[k]=v}}
        return scalarBatchPlan([{config:'network',section:'lan',type:'interface',before,values},...m.edits],'LAN 及已识别依赖迁移 '+address+'/'+prefix)
      })
    },
    async setLan(beforeAddress:string,beforePrefix:number,address:string,prefix:number){
      return tx.run(async()=>{
        const x=await lanContext(),s=x.s
        if(x.sub.address!==beforeAddress||x.sub.prefix!==beforePrefix||typeof s.ipaddr!=='string'||s.ipaddr.includes('/')||typeof s.netmask!=='string'||!Number.isInteger(prefix)||prefix<16||prefix>30)
          throw new ApiError('unsupported','仅支持现有标准独立 IPv4 地址及掩码')
        const mask=toIp(2**32-2**(32-prefix))
        const next=parseLanSubnet({'.type':'interface',proto:'static',ipaddr:address,netmask:mask})
        if(!next)throw new ApiError('invalid','LAN 地址或子网掩码无效')
        // A new subnet requires migrating reservations, DHCP and dependent
        // firewall/DNS/plugin rules. This dedicated editor cannot guess them.
        if(next.base!==x.sub.base||next.size!==x.sub.size)throw new ApiError('unsupported','跨子网迁移需原生网络配置流程')
        if(address!==beforeAddress&&typeof location!=='undefined'&&location.hostname===beforeAddress)throw new ApiError('invalid','当前正在通过旧 LAN IP 管理，无法在新地址确认。请先使用不会改变的管理域名或其他接口')
        if(x.pool.ignore==='1'||x.pool.dynamicdhcp==='0'||!validPool(next,Number(x.pool.start),Number(x.pool.limit),x.leases.flatMap(l=>typeof l.ipaddr==='string'?[l.ipaddr]:[])))throw new ApiError('invalid','新管理 IP 会与 DHCP 地址池或租约冲突')
        if(Object.values(x.dhcp).some(r=>r['.type']==='host'&&r.ip===address))throw new ApiError('invalid','新地址已被静态 DHCP 保留')
        if(x.interfaces.some(i=>i.interface!=='lan'&&i['ipv4-address']?.some(a=>a.address===address)))throw new ApiError('invalid','新地址已分配给其他接口')
        const hints=await client.callRead<Record<string,{ipaddrs?:unknown}>>('luci-rpc','getHostHints')
        if(!hints||typeof hints!=='object'||Array.isArray(hints)||Object.values(hints).some(h=>Array.isArray(h?.ipaddrs)&&h.ipaddrs.includes(address)))throw new ApiError('invalid','新管理地址已被设备使用或无法核对')
        return scalarPlan('network','lan',s,{ipaddr:address,netmask:mask},'LAN 管理地址 '+address)
      })
    },
    async ipv6(){
      return {...v6Config(await read('network')),canWrite:await configPermissions(client,'network',['set'])}
    },
    async setPrefix(kind:'lan'|'wan6',value:string){
      return tx.run(async()=>{
        const all=await read('network'),s=v6Config(all)
        if(kind==='lan'){
          if(!s.lanSupported||!['0','48','56','60','64'].includes(value))throw new ApiError('invalid','仅支持现有静态 LAN 的 0/48/56/60/64 前缀长度')
          return scalarPlan('network','lan',all.lan!,{ip6assign:value},'LAN IPv6 前缀分配 '+value)
        }
        if(kind!=='wan6'||!s.wanSupported||!['auto','no','48','56','60','64'].includes(value))throw new ApiError('invalid','仅支持现有 DHCPv6 WAN 的前缀请求')
        return scalarPlan('network','wan6',all.wan6!,{reqprefix:value},'WAN6 请求前缀 '+value)
      })
    },
    async setV6Address(value:string){
      return tx.run(async()=>{
        const all=await read('network'),s=all.wan6
        if(!s||s['.type']!=='interface'||s.proto!=='dhcpv6'||!['try','force','none'].includes(value)||(s.reqaddress!==undefined&&!['try','force','none'].includes(str(s.reqaddress))))throw new ApiError('unsupported','仅支持标准 DHCPv6 地址请求设置')
        return scalarPlan('network','wan6',s,{reqaddress:value},'WAN6 地址请求 '+value)
      })
    },
    async setV6Dns(peer:boolean,input:string){
      const dns=ipv6DnsList(input)
      if(typeof peer!=='boolean'||!peer&&!dns.length)throw new ApiError('invalid','关闭自动 DNS 时必须提供 IPv6 DNS')
      return tx.run(async()=>{
        const all=await read('network'),s=all.wan6
        if(!s||!v6Config(all).dnsSupported)throw new ApiError('unsupported','非标准 WAN6 DNS 配置')
        const old=list(s.dns),flag=peer?'1':'0',values:Record<string,unknown>={},delta:unknown[][]=[]
        if(s.peerdns!==flag){values.peerdns=flag;delta.push(['set','wan6','peerdns',flag])}
        if(JSON.stringify(old)!==JSON.stringify(dns)){
          if(!dns.length)throw new ApiError('unsupported','清空现有自定义 DNS 请使用原生配置；可先启用自动 DNS')
          values.dns=dns
          if(s.dns!==undefined)delta.push(['remove','wan6','dns'])
          for(const v of dns)delta.push(['list-add','wan6','dns',v])
        }
        if(!delta.length)throw new ApiError('invalid','没有变化')
        return {config:'network',method:'set',args:{section:'wan6',values},label:'WAN6 DNS',matches:raw=>exactDeltas(raw,'network',delta),verify:rows=>rows.wan6?.peerdns===flag&&JSON.stringify(list(rows.wan6?.dns))===JSON.stringify(dns)}
      })
    },
    async wan(){
      const all=await read('network'),s=all.wan
      return {supported:standardWan(s)&&!!parseLanSubnet(all.lan),proto:str(s?.proto),address:str(s?.ipaddr),mask:str(s?.netmask),gateway:str(s?.gateway),pppoe:await pppoeAvailable().catch(()=>false),canWrite:await configPermissions(client,'network',['set'])}
    },
    async setWan(before:string,proto:string,address:string,mask:string,gateway:string,username='',password=''){
      return tx.run(async()=>{
        const all=await read('network'),s=all.wan
        if(!s||!standardWan(s)||s.proto!==before||!parseLanSubnet(all.lan)||!['dhcp','static','pppoe'].includes(proto))throw new ApiError('unsupported','仅支持标准现有 DHCP/静态/PPPoE WAN')
        if(proto==='static'&&!validWanStatic(address,mask,gateway,parseLanSubnet(all.lan)))throw new ApiError('invalid','静态地址、网关无效，或与 LAN 子网冲突')
        if(proto==='pppoe'&&(!await pppoeAvailable()||!validPppoeCredential(username)||!validPppoeCredential(password)))throw new ApiError('invalid','需要已安装 PPPoE 支持及有效的新拨号凭据')
        const values:Record<string,string>=proto==='dhcp'?{proto}:proto==='pppoe'?{proto,username,password}:{proto,ipaddr:address,netmask:mask,gateway}
        return scalarPlan('network','wan',s,values,'WAN 协议 '+proto)
      })
    },
    async routes(){
      const all=await read('network')
      return {rows:Object.entries(all).filter(([,s])=>s['.type']==='route').map(([k,s])=>routeRow(k,s)),canWrite:await configPermissions(client,'network',['add','delete'])}
    },
    async route(iface:string,target:string,gateway:string,metric:string,removeSection?:string){
      return tx.run(async()=>{
        const all=await read('network')
        if(removeSection){
          const s=all[removeSection]
          if(!s||!routeRow(removeSection,s).managed)throw new ApiError('invalid','仅能删除未被改写的 MyWrt 路由')
          return {config:'network',method:'delete',args:{section:removeSection},label:'移除静态路由 '+str(s.target),
            matches:raw=>exactDeltas(raw,'network',[['remove',removeSection]]),verify:rows=>!Object.hasOwn(rows,removeSection)}
        }
        const net=ipv4Network(target),sub=parseLanSubnet(all.lan),gw=number(gateway)
        if(iface!=='lan'||!net||!sub||gw===null||gw<=sub.base||gw>=sub.base+sub.size-1||gw===sub.gateway||!/^\d{1,4}$/.test(metric))
          throw new ApiError('invalid','仅支持 LAN 内其他网关的规范 IPv4 目标网段，不允许默认路由')
        if(net.base<sub.base+sub.size&&sub.base<net.base+net.size)throw new ApiError('invalid','目标网段与 LAN 重叠')
        if(Object.values(all).some(s=>s['.type']==='route'&&(str(s.target)===target||str(s.target)===target.split('/')[0])))throw new ApiError('invalid','已有同目标路由')
        const section='mywrt_route_'+Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>v.toString(16).padStart(2,'0')).join('')
        if(Object.hasOwn(all,section))throw new ApiError('invalid','路由名称已存在')
        const values={interface:iface,target:net.target,gateway,metric:String(Number(metric))}
        return {config:'network',method:'add',args:{type:'route',name:section,values},label:'新增静态路由 '+target,
          matches:raw=>['set','add'].some(cmd=>exactDeltas(raw,'network',[[cmd,section,'route'],...Object.entries(values).map(([k,v])=>['set',section,k,v])])),
          verify:rows=>!!rows[section]&&routeRow(section,rows[section]!).managed&&Object.entries(values).every(([k,v])=>rows[section]?.[k]===v)}
      })
    },
    async aclCandidates(){return parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))},
    async restrictPort(macInput:string,proto:string,portInput:string,remove=false){
      return tx.run(async()=>{
        const mac=macInput.toUpperCase(),port=Number(portInput)
        if(!validFwxMac(mac)||!['tcp','udp'].includes(proto)||!/^\d{1,5}$/.test(portInput)||port<1||port>65535)throw new ApiError('invalid','设备、协议或端口无效')
        const section='mywrt_acl_'+mac.replaceAll(':','').toLowerCase()+'_'+proto+'_'+port
        const all=await read('firewall'),zones=Object.values(all).filter(s=>s['.type']==='zone')
        if(zones.filter(s=>s.name==='lan'&&list(s.network).includes('lan')).length!==1||zones.filter(s=>s.name==='wan'&&list(s.network).includes('wan')).length!==1)throw new ApiError('unsupported','缺少标准 LAN/WAN 区域')
        if(remove){
          if(!all[section]||!restrictedRule(section,all[section]!))throw new ApiError('invalid','仅允许删除 MyWrt 创建且未被修改的规则')
          return {config:'firewall',method:'delete',args:{section},label:'移除设备端口限制',matches:raw=>exactDeltas(raw,'firewall',[['remove',section]]),verify:rows=>!Object.hasOwn(rows,section)}
        }
        if(Object.hasOwn(all,section)||!(await this.aclCandidates()).some(l=>l.mac===mac))throw new ApiError('invalid','规则已存在或设备无有效租约')
        const values={name:'MyWrt '+proto.toUpperCase()+' restriction '+mac+':'+port,src:'lan',dest:'wan',src_mac:mac,proto,dest_port:String(port),target:'REJECT'}
        return {config:'firewall',method:'add',args:{type:'rule',name:section,values},label:'设备 '+mac+' '+proto+' '+port+' WAN 端口限制',
          matches:raw=>['set','add'].some(cmd=>exactDeltas(raw,'firewall',[[cmd,section,'rule'],...Object.entries(values).map(([k,v])=>['set',section,k,v])])),
          verify:rows=>!!rows[section]&&restrictedRule(section,rows[section]!)}
      })
    },
    async firewall(){
      const all=await read('firewall')
      const d=Object.entries(all).filter(([,s])=>s['.type']==='defaults')
      const defaults=d.length===1?d[0]![1]:null
      return {zones:Object.entries(all).filter(([,s])=>s['.type']==='zone').map(([section,s])=>({section,name:str(s.name),networks:list(s.network),input:str(s.input),output:str(s.output),forward:str(s.forward),masq:str(s.masq),canForward:zoneForwardChoice(s,section)})),
        rules:Object.entries(all).filter(([,s])=>s['.type']==='rule').slice(0,300).map(([section,s])=>({section,name:str(s.name),src:str(s.src),dest:str(s.dest),proto:list(s.proto),port:list(s.dest_port),target:str(s.target),enabled:str(s.enabled),mac:str(s.src_mac),managed:restrictedRule(section,s),canToggle:named(section)&&s.src==='lan'&&s.dest==='wan'&&['REJECT','DROP'].includes(str(s.target))&&(s.enabled===undefined||['0','1'].includes(str(s.enabled)))})),
        canRules:await configPermissions(client,'firewall',['add','delete']),canZone:await configPermissions(client,'firewall',['set']),flow:str(defaults?.flow_offloading),hardware:str(defaults?.flow_offloading_hw),canWrite:!!defaults&&named(d[0]![0])&&await configPermissions(client,'firewall',['set'])}
    },
    async setZoneForward(section:string,before:string,next:string){
      return tx.run(async()=>{
        const all=await read('firewall'),s=all[section]
        if(!s||!zoneForwardChoice(s,section)||s.forward!==before||!['REJECT','DROP'].includes(next)||next===before||Object.values(all).filter(r=>r['.type']==='zone'&&r.name===s.name).length!==1)throw new ApiError('unsupported','仅允许收紧标准单网络 LAN/guest 区域的默认转发策略')
        return scalarPlan('firewall',section,s,{forward:next},'区域 '+str(s.name)+' 默认转发 '+next)
      })
    },
    async setRuleEnabled(section:string,before:string,next:boolean){
      return tx.run(async()=>{
        if(!named(section)||typeof next!=='boolean'||!['','0','1'].includes(before))throw new ApiError('invalid','无效规则状态')
        const all=await read('firewall'),s=all[section]
        if(!s||s['.type']!=='rule'||str(s.enabled)!==before||s.enabled!==undefined&&typeof s.enabled!=='string'||(s.enabled!=='0')===next)throw new ApiError('invalid','规则已变化或格式不支持')
        if(s.src!=='lan'||s.dest!=='wan'||!['REJECT','DROP'].includes(str(s.target)))throw new ApiError('unsupported','仅支持 LAN 到 WAN 拒绝规则启停；其他规则保留原生管理')
        return scalarPlan('firewall',section,s,{enabled:next?'1':'0'},(next?'启用':'停用')+'通信拒绝规则')
      })
    },
    async offload(enabled:boolean){
      return tx.run(async()=>{
        const all=await read('firewall'),d=Object.entries(all).filter(([,s])=>s['.type']==='defaults')
        if(d.length!==1||!named(d[0]![0])||typeof enabled!=='boolean')throw new ApiError('unsupported','非标准 firewall defaults')
        const [section,s]=d[0]!
        if(enabled&&s.flow_offloading_hw==='1')throw new ApiError('invalid','已有硬件加速设置，使用原生页面')
        // Do not turn on offload when shaping/filtering/transparent proxy may
        // require every packet. Only explicit disable is supported here.
        if(enabled)throw new ApiError('unsupported','开启加速需核对代理和过滤兼容性，使用原生页面')
        return scalarPlan('firewall',section,s,{flow_offloading:'0',flow_offloading_hw:'0'},'关闭软件及硬件流量卸载')
      })
    }
  }
}
