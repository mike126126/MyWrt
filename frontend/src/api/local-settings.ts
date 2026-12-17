import type { ApiClient } from './client'
import { ApiError } from './errors'
import { configPermissions, exactDeltas, noChanges, uciValues, type UciSection, type UciTransaction } from './uci-transaction'
import { ipv4Dns } from './network-config'

export function validHost(value:string):boolean {
  return value.length<=253 && value.split('.').every(label=>/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label))
}
export function canonicalDomain(value:string):string {
  const name=value.trim().toLowerCase().replace(/\.$/,'')
  if(!validHost(name)||!name.includes('.')||/^[0-9.]+$/.test(name))throw new ApiError('invalid','请输入合法的完整域名，不含通配符、协议或路径')
  return name
}
export function ntpServers(value:string):string[] {
  const servers=[...new Set(value.split(/[\s,]+/).filter(Boolean).map(s=>s.toLowerCase()))]
  if(!servers.length||servers.length>8||servers.some(s=>!validHost(s)||(/^[0-9.]+$/.test(s)&&!ipv4Dns(s))))throw new ApiError('invalid','请输入 1–8 个有效服务器域名或 IPv4 地址')
  return servers
}
export function parseTimezones(raw:unknown){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new ApiError('invalid','无法读取系统时区列表')
  return Object.entries(raw).flatMap(([name,v])=>{
    if(!v||typeof v!=='object'||!/^([A-Za-z0-9_+.-]+\/)*[A-Za-z0-9_+.-]+$/.test(name)||name.length>128)return []
    const zone=v as {tzstring?:unknown;active?:unknown}
    return typeof zone.tzstring==='string'&&zone.tzstring.length>0&&zone.tzstring.length<=128&&!/[\x00-\x1f\x7f]/.test(zone.tzstring)?[{name,tz:zone.tzstring,active:zone.active===true}]:[]
  }).sort((a,b)=>a.name.localeCompare(b.name))
}
export const accountingService=(name:string)=>['vnstat','vnstatd','nlbwmon'].includes(name)
const own=(o:object,k:string)=>Object.hasOwn(o,k)
const keys=(s:UciSection)=>Object.keys(s).filter(k=>!k.startsWith('.')).sort().join(',')
const sectionId=(s:string)=>/^mywrt_domain_[0-9a-f]{16}$/.test(s)
function domainRow(section:string,s:UciSection){
  const name=typeof s.name==='string'?s.name:''
  const ip=typeof s.ip==='string'?s.ip:''
  return {section,name,ip,managed:sectionId(section)&&s['.type']==='domain'&&keys(s)==='ip,name'&&!!name&&ipv4Dns(ip)}
}
function standardDns(sections:Record<string,UciSection>):boolean{
  return Object.values(sections).filter(s=>s['.type']==='dnsmasq').length===1
}
export function hasDomainConflict(sections:Record<string,UciSection>,name:string):boolean {
  const norm=(v:string)=>v.toLowerCase().replace(/\.$/,'')
  return Object.values(sections).some(s=>{
    if(!['domain','host','cname'].includes(String(s['.type'])))return false
    const raw=s['.type']==='cname'?s.cname:s.name
    const names=Array.isArray(raw)?raw:typeof raw==='string'?raw.split(/\s+/):[]
    return names.some(v=>typeof v==='string'&&norm(v)===name)
  })
}
export function createLocalSettingsApi(client:ApiClient,tx:UciTransaction){
  const read=async(config:string)=>uciValues(await client.callRead('uci','get',{config}))
  async function domains(){
    const all=await read('dhcp')
    return {supported:standardDns(all),canWrite:await configPermissions(client,'dhcp',['add','delete']),
      entries:Object.entries(all).filter(([,s])=>s['.type']==='domain').map(([k,s])=>domainRow(k,s))}
  }
  async function addDomain(input:string,ip:string){
    return tx.run(async()=>{
      const name=canonicalDomain(input)
      if(!ipv4Dns(ip))throw new ApiError('invalid','请输入有效 IPv4 地址')
      const all=await read('dhcp')
      if(!standardDns(all))throw new ApiError('unsupported','仅支持单实例 dnsmasq 配置')
      if(hasDomainConflict(all,name))throw new ApiError('invalid','域名已存在于本地 DNS 配置')
      const section='mywrt_domain_'+Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('')
      if(own(all,section))throw new ApiError('invalid','目标配置已存在')
      const values={name,ip}
      return {config:'dhcp',method:'add',args:{type:'domain',name:section,values},label:'本地 DNS '+name+' → '+ip,
        matches:raw=>['set','add'].some(cmd=>exactDeltas(raw,'dhcp',[[cmd,section,'domain'],['set',section,'name',name],['set',section,'ip',ip]])),
        verify:rows=>!!rows[section]&&domainRow(section,rows[section]!).managed&&rows[section]!.name===name&&rows[section]!.ip===ip}
    })
  }
  async function removeDomain(section:string,name:string,ip:string){
    return tx.run(async()=>{
      const all=await read('dhcp'),row=all[section]
      if(!standardDns(all)||!row||!domainRow(section,row).managed||row.name!==name||row.ip!==ip)throw new ApiError('invalid','仅能删除未被修改的 MyWrt 本地 DNS 记录')
      return {config:'dhcp',method:'delete',args:{section},label:'移除本地 DNS '+name,
        matches:raw=>exactDeltas(raw,'dhcp',[['remove',section]]),verify:rows=>!own(rows,section)}
    })
  }
  async function ntp(){
    const all=await read('system'),s=all.ntp
    const now=await client.callRead<{result?:unknown}>('luci','getUnixtime')
    const servers=Array.isArray(s?.server)?s.server.filter((v):v is string=>typeof v==='string'):[]
    return {supported:s?.['.type']==='timeserver',enabled:s?.['.type']==='timeserver'?s.enabled!=='0':null,explicitEnabled:s?.enabled==='0'?false:s?.enabled==='1'?true:null,servers,
      timestamp:typeof now.result==='number'&&Number.isSafeInteger(now.result)&&now.result>0?now.result:null,
      canWrite:await configPermissions(client,'system',['set'])}
  }
  async function setNtpEnabled(before:boolean,next:boolean){
    return tx.run(async()=>{
      if(typeof before!=='boolean'||typeof next!=='boolean'||before===next)throw new ApiError('invalid','无效 NTP 开关')
      const s=(await read('system')).ntp
      if(s?.['.type']!=='timeserver'||!['0','1'].includes(String(s.enabled))||typeof s.enabled!=='string'||(s.enabled==='1')!==before)throw new ApiError('unsupported','NTP 开关非标准或已改变')
      const value=next?'1':'0'
      return {config:'system',method:'set',args:{section:'ntp',values:{enabled:value}},label:'NTP 客户端开关',
        matches:raw=>exactDeltas(raw,'system',[['set','ntp','enabled',value]]),verify:rows=>rows.ntp?.['.type']==='timeserver'&&rows.ntp.enabled===value}
    })
  }
  async function setNtp(value:string){
    return tx.run(async()=>{
      const servers=ntpServers(value),all=await read('system'),s=all.ntp
      if(s?.['.type']!=='timeserver'||(own(s,'server')&&!Array.isArray(s.server)))throw new ApiError('unsupported','非标准 NTP 配置，不覆盖')
      if(JSON.stringify(s.server)===JSON.stringify(servers))throw new ApiError('invalid','服务器没有变化')
      const expected:unknown[][]=[]
      if(own(s,'server'))expected.push(['remove','ntp','server'])
      for(const v of servers)expected.push(['list-add','ntp','server',v])
      return {config:'system',method:'set',args:{section:'ntp',values:{server:servers}},label:'NTP 时间服务器',
        matches:raw=>exactDeltas(raw,'system',expected),
        verify:rows=>rows.ntp?.['.type']==='timeserver'&&JSON.stringify(rows.ntp.server)===JSON.stringify(servers)}
    })
  }
  async function timezone(){
    const [all,zones]=await Promise.all([read('system'),client.callRead('luci','getTimezones')])
    const entries=Object.entries(all).filter(([,s])=>s['.type']==='system')
    const s=entries.length===1?entries[0]![1]:undefined
    return {zones:parseTimezones(zones),current:typeof s?.zonename==='string'?s.zonename:'',canWrite:!!s&&await configPermissions(client,'system',['set'])}
  }
  async function setTimezone(name:string){
    return tx.run(async()=>{
      const [all,raw]=await Promise.all([read('system'),client.callRead('luci','getTimezones')])
      const entries=Object.entries(all).filter(([,s])=>s['.type']==='system')
      const zone=parseTimezones(raw).find(z=>z.name===name)
      if(!zone||entries.length!==1)throw new ApiError('unsupported','时区不存在或系统配置非标准')
      const [section,s]=entries[0]!
      if(!/^[A-Za-z0-9_]{1,64}$/.test(section)||Array.isArray(s.zonename)||Array.isArray(s.timezone))throw new ApiError('unsupported','系统配置非标准')
      const values:Record<string,string>={}
      if(s.zonename!==zone.name)values.zonename=zone.name
      if(s.timezone!==zone.tz)values.timezone=zone.tz
      if(!Object.keys(values).length)throw new ApiError('invalid','时区没有变化')
      return {config:'system',method:'set',args:{section,values},label:'系统时区 '+zone.name,
        matches:raw=>exactDeltas(raw,'system',Object.entries(values).map(([k,v])=>['set',section,k,v])),
        verify:rows=>rows[section]?.['.type']==='system'&&rows[section]?.zonename===zone.name&&rows[section]?.timezone===zone.tz}
    })
  }
  async function services(){
    const raw=await client.callRead<Record<string,unknown>>('rc','list',{skip_running_check:true})
    if(!raw||typeof raw!=='object'||raw.error)throw new ApiError('unsupported','无法读取原生启动项')
    const canChange=await client.checkAccess('ubus','rc','init')&&await client.checkAccess('ubus','rc','list')
    const running=await Promise.all(Object.keys(raw).filter(accountingService).map(async name=>{
      const r=await client.callRead<Record<string,{running?:unknown}>>('rc','list',{name,skip_running_check:false})
      return [name,typeof r[name]?.running==='boolean'?r[name]!.running:null] as const
    }))
    const states=new Map(running)
    return Object.entries(raw).flatMap(([name,value])=>{
      if(!/^[A-Za-z0-9_.-]{1,64}$/.test(name)||!value||typeof value!=='object')return []
      const v=value as {enabled?:unknown;start?:unknown;stop?:unknown}
      return [{name,enabled:typeof v.enabled==='boolean'?v.enabled:null,index:typeof v.start==='number'&&Number.isInteger(v.start)?String(v.start):'—',canChange:canChange&&accountingService(name)&&typeof v.enabled==='boolean',running:states.get(name)??null}]
    }).sort((a,b)=>a.name.localeCompare(b.name))
  }
  async function setAccountingStartup(name:string,before:boolean,enabled:boolean){
    if(!accountingService(name)||typeof before!=='boolean'||typeof enabled!=='boolean'||before===enabled)
      throw new ApiError('invalid','仅支持已知流量计量服务的自启状态变更')
    return tx.guardUpdate(async()=>{
      const sid=client.currentSession
      if(!sid||client.mode!=='router'||!client.isAuthenticated)throw new ApiError('auth','需要真实路由器登录')
      if(!await client.checkAccess('ubus','rc','list')||!await client.checkAccess('ubus','rc','init'))
        throw new ApiError('permission','缺少原生启动项权限')
      const update=await client.callRead<Record<string,unknown>>('mywrt.update','status')
      if(update.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(update.state))||
          !noChanges(await client.callRead('uci','changes')))
        throw new ApiError('invalid','存在软件包更新或未提交配置，请先处理')
      const readEnabled=async()=>{
        const rows=await client.callRead<Record<string,{enabled?:unknown}>>('rc','list',{name,skip_running_check:true})
        const v=rows[name]?.enabled
        if(typeof v!=='boolean')throw new ApiError('unsupported','无法核对实际自启状态')
        return v
      }
      if(await readEnabled()!==before||client.currentSession!==sid)throw new ApiError('invalid','启动项状态已变化，请重新读取')
      // rc.init acknowledges completion even when the init script fails.
      // Never treat an RPC response alone as proof of success.
      await client.callWrite('rc','init',{name,action:enabled?'enable':'disable'},{timeout:15000})
      if(client.currentSession!==sid||await readEnabled()!==enabled)
        throw new ApiError('invalid','未能确认自启状态变化，请核对原生页面，不要重复执行')
      return enabled
    })
  }
  async function setAccountingRunning(name:string,before:boolean,running:boolean){
    if(!accountingService(name)||typeof before!=='boolean'||typeof running!=='boolean'||before===running)throw new ApiError('invalid','无效计量服务操作')
    return tx.guardUpdate(async()=>{
      const sid=client.currentSession
      if(!sid||client.mode!=='router'||!client.isAuthenticated)throw new ApiError('auth','需要真实路由器登录')
      if(!await client.checkAccess('ubus','rc','list')||!await client.checkAccess('ubus','rc','init'))throw new ApiError('permission','缺少原生服务管理权限')
      const update=await client.callRead<Record<string,unknown>>('mywrt.update','status')
      if(update.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(update.state))||!noChanges(await client.callRead('uci','changes')))
        throw new ApiError('invalid','存在软件包操作或未提交配置')
      const check=async()=>{
        const r=await client.callRead<Record<string,{running?:unknown}>>('rc','list',{name,skip_running_check:false})
        return typeof r[name]?.running==='boolean'?r[name]!.running:null
      }
      if(await check()!==before||client.currentSession!==sid)throw new ApiError('invalid','服务状态已变化或无法核对')
      await client.callWrite('rc','init',{name,action:running?'start':'stop'},{timeout:15000})
      if(client.currentSession!==sid||await check()!==running)throw new ApiError('invalid','未能核对服务状态，不要重复执行，请重新读取')
      return running
    })
  }
  return {domains,addDomain,removeDomain,ntp,setNtp,setNtpEnabled,timezone,setTimezone,services,setAccountingStartup,setAccountingRunning}
}
