import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,uciValues,type UciTransaction,type UciSection,type UciPlan} from './uci-transaction'
import {parseLanSubnet,ipv4Dns} from './network-config'
export type RoutingMode='ipv6'|'route'|'firewall'|'acl'|'fastnat'|'wan'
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
  return !!s&&s['.type']==='interface'&&['dhcp','static'].includes(str(s.proto))&&!!str(s.device)&&
    fields(s).every(k=>['proto','device','ipaddr','netmask','gateway','peerdns','dns','metric','ipv6'].includes(k))&&
    ['ipaddr','netmask','gateway'].every(k=>s[k]===undefined||typeof s[k]==='string')
}
function v6Config(all:Record<string,UciSection>){
  const lan=all.lan,wan6=all.wan6
  return {lanSupported:lan?.['.type']==='interface'&&lan.proto==='static'&&(lan.ip6assign===undefined||/^\d{1,3}$/.test(str(lan.ip6assign))),
    wanSupported:wan6?.['.type']==='interface'&&wan6.proto==='dhcpv6'&&(wan6.reqprefix===undefined||/^(auto|no|\d{1,3})$/.test(str(wan6.reqprefix))),
    lanPrefix:str(lan?.ip6assign),wanPrefix:str(wan6?.reqprefix)}
}
export function createRoutingApi(client:ApiClient,tx:UciTransaction){
  const read=async(config:string)=>uciValues(await client.callRead('uci','get',{config}))
  return {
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
    async wan(){
      const all=await read('network'),s=all.wan
      return {supported:standardWan(s)&&!!parseLanSubnet(all.lan),proto:str(s?.proto),address:str(s?.ipaddr),mask:str(s?.netmask),gateway:str(s?.gateway),canWrite:await configPermissions(client,'network',['set'])}
    },
    async setWan(before:string,proto:string,address:string,mask:string,gateway:string){
      return tx.run(async()=>{
        const all=await read('network'),s=all.wan
        if(!s||!standardWan(s)||s.proto!==before||!parseLanSubnet(all.lan)||!['dhcp','static'].includes(proto))throw new ApiError('unsupported','仅支持标准现有 DHCP/静态 WAN')
        if(proto==='static'&&!validWanStatic(address,mask,gateway,parseLanSubnet(all.lan)))throw new ApiError('invalid','静态地址、网关无效，或与 LAN 子网冲突')
        const values:Record<string,string>=proto==='dhcp'?{proto}:{proto,ipaddr:address,netmask:mask,gateway}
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
    async firewall(){
      const all=await read('firewall')
      const d=Object.entries(all).filter(([,s])=>s['.type']==='defaults')
      const defaults=d.length===1?d[0]![1]:null
      return {zones:Object.entries(all).filter(([,s])=>s['.type']==='zone').map(([section,s])=>({section,name:str(s.name),networks:list(s.network),input:str(s.input),output:str(s.output),forward:str(s.forward),masq:str(s.masq)})),
        rules:Object.entries(all).filter(([,s])=>s['.type']==='rule').slice(0,300).map(([section,s])=>({section,name:str(s.name),src:str(s.src),dest:str(s.dest),proto:list(s.proto),port:list(s.dest_port),target:str(s.target),enabled:str(s.enabled)})),
        flow:str(defaults?.flow_offloading),hardware:str(defaults?.flow_offloading_hw),canWrite:!!defaults&&named(d[0]![0])&&await configPermissions(client,'firewall',['set'])}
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
