import type {ApiClient} from './client'
import {ApiError} from './errors'
import {uciValues,configPermissions,exactDeltas,type UciSection,type UciTransaction} from './uci-transaction'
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
export function managementPort(v:string){
  return /^\d{1,5}$/.test(v)&&Number(v)>=1024&&Number(v)<=65535&&String(Number(v))===v
}
const sectionName=(v:string)=>/^[A-Za-z0-9_]{1,64}$/.test(v)
function listenerPort(v:unknown){
  if(typeof v!=='string')return null
  const m=v.match(/^(?:.*:)?(\d{1,5})$/)
  const n=Number(m?.[1])
  return Number.isInteger(n)&&n>0&&n<=65535?n:null
}
export function canEnableRedirect(row:ReturnType<typeof projectManagement>[number],protocol:string,port:string){
  return sectionName(row.section)&&row.redirect===false&&protocol==='https:'&&row.https.some(v=>listenerPort(v)===Number(port||'443'))&&row.http.length>0
}
export function createAdvancedStatusApi(client:ApiClient,tx:UciTransaction){
  const read=async(config:'uhttpd'|'dropbear')=>uciValues(await client.callRead('uci','get',{config,type:config}))

  return {
    async ipv6(signal?:AbortSignal){return projectIpv6(await client.callRead('network.interface','dump',{},{signal}))},
    async management(signal?:AbortSignal){
      const results=await Promise.allSettled((['uhttpd','dropbear'] as const).map(async config=>{
        if(!await client.checkAccess('uci',config,'read'))throw new ApiError('permission','缺少 '+config+' 配置读取权限')
        return projectManagement(uciValues(await client.callRead('uci','get',{config,type:config},{signal})),config)
      }))
      return {web:results[0]?.status==='fulfilled'?results[0].value:null,ssh:results[1]?.status==='fulfilled'?results[1].value:null,canWeb:results[0]?.status==='fulfilled'&&await configPermissions(client,'uhttpd',['set']),canSsh:results[1]?.status==='fulfilled'&&await configPermissions(client,'dropbear',['set'])}
    },
    async enableRedirect(section:string){
      return tx.run(async()=>{
        const rows=await read('uhttpd'),s=rows[section],row=projectManagement(rows,'uhttpd').find(r=>r.section===section)
        if(!row||!s||s.redirect_https!=='0'||typeof location==='undefined'||!canEnableRedirect(row,location.protocol,location.port))throw new ApiError('unsupported','仅支持已通过现有 HTTPS 监听访问时开启重定向')
        return {config:'uhttpd',verifyType:'uhttpd',method:'set',args:{section,values:{redirect_https:'1'}},label:'开启 HTTPS 重定向',matches:raw=>exactDeltas(raw,'uhttpd',[['set',section,'redirect_https','1']]),verify:all=>all[section]?.['.type']==='uhttpd'&&all[section]?.redirect_https==='1'}
      })
    },
    async setSshPort(section:string,before:string,next:string){
      return tx.run(async()=>{
        if(!sectionName(section)||!managementPort(next)||before===next)throw new ApiError('invalid','SSH 新端口须为 1024–65535 且不同于当前端口')
        const [ssh,web]=await Promise.all([read('dropbear'),read('uhttpd')]),s=ssh[section]
        if(!s||s['.type']!=='dropbear'||s.Port!==before||s.enable==='0')throw new ApiError('unsupported','SSH 监听配置已变化或不是标准启用实例')
        if(Object.entries(ssh).some(([k,r])=>k!==section&&(r.Port===undefined?Number(next)===22:typeof r.Port!=='string'||listenerPort(r.Port)===Number(next)))||projectManagement(web,'uhttpd').some(r=>[...r.http,...r.https].some(v=>listenerPort(v)===Number(next))))throw new ApiError('invalid','端口与其他已配置管理监听冲突或无法核对')
        return {config:'dropbear',verifyType:'dropbear',method:'set',args:{section,values:{Port:next}},label:'SSH 端口 '+next,matches:raw=>exactDeltas(raw,'dropbear',[['set',section,'Port',next]]),verify:all=>all[section]?.['.type']==='dropbear'&&all[section]?.Port===next}
      })
    }
  }
}
