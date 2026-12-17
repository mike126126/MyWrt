import type {ApiClient} from './client'
import {ApiError} from './errors'
import {validHost} from './local-settings'
import {ipv4Dns} from './network-config'
import {noChanges,type UciTransaction} from './uci-transaction'
const bounded=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null
export function speedArgs(host:string,port:string,direction:'upload'|'download',rate:string){
  const target=host.trim().replace(/\.$/,'')
  if(!validHost(target)||(/^[0-9.]+$/.test(target)&&!ipv4Dns(target))||!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535||
    !['10','50','100','200','500','1000'].includes(rate)||!['upload','download'].includes(direction))throw new ApiError('invalid','测速目标、端口、速率上限或方向无效')
  return ['-4','-c',target,'-p',String(Number(port)),'-t','5','-P','1','-b',rate+'M','--connect-timeout','3000','-J',...(direction==='download'?['-R']:[])]
}
export function speedResult(raw:unknown){
  const r=raw as {end?:{sum_sent?:{bits_per_second?:unknown;bytes?:unknown;seconds?:unknown;retransmits?:unknown};sum_received?:{bits_per_second?:unknown;bytes?:unknown;seconds?:unknown}};error?:unknown}|null
  const sent=r?.end?.sum_sent,received=r?.end?.sum_received
  if(r?.error||!sent||!received||bounded(sent.bits_per_second)===null||bounded(received.bits_per_second)===null||
    bounded(received.seconds)===null||Number(received.seconds)<=0||bounded(received.bytes)===null)
    throw new ApiError('invalid','iperf3 未返回完整测速结果')
  return {sentBps:Number(sent.bits_per_second),receivedBps:Number(received.bits_per_second),bytes:Number(received.bytes),seconds:Number(received.seconds),retransmits:bounded(sent.retransmits)}
}
const cronCommands={vnstat:'/etc/init.d/vnstat reload',nlbwmon:'/etc/init.d/nlbwmon reload'} as const
export type CronAction=keyof typeof cronCommands
export function cronDays(days:readonly number[]){
  if(!Array.isArray(days)||!days.length||days.length>7||days.some(d=>!Number.isInteger(d)||d<0||d>6)||new Set(days).size!==days.length)
    throw new ApiError('invalid','请选择有效且不重复的星期')
  return days.length===7?'*':[...days].sort((a,b)=>a-b).join(',')
}
const everyDay=[0,1,2,3,4,5,6] as const
export function managedCronLine(action:CronAction,hour:number,minute:number,days:readonly number[]=everyDay){
  if(!Object.hasOwn(cronCommands,action)||!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59)throw new ApiError('invalid','计划任务参数无效')
  return minute+' '+hour+' * * '+cronDays(days)+' '+cronCommands[action]+' # mywrt-'+action
}
function parseManagedCron(line:string,action:CronAction){
  const parts=line.split(' ')
  try{
    const days=parts[4]==='*'?[...everyDay]:parts[4]?.split(',').map(Number)??[]
    return line===managedCronLine(action,Number(parts[1]),Number(parts[0]),days)?{hour:Number(parts[1]),minute:Number(parts[0]),days}:null
  }catch{return null}
}
export function editManagedCron(raw:string,action:CronAction,hour:number,minute:number,remove:boolean,days:readonly number[]=everyDay){
  if(raw.length>65536||raw.includes('\0')||typeof remove!=='boolean')throw new ApiError('invalid','计划任务格式不支持')
  const next=managedCronLine(action,hour,minute,days)
  const lines=raw.split('\n'),suffix=' # mywrt-'+action
  const matches=lines.map((l,i)=>({l,i})).filter(x=>x.l.endsWith(suffix))
  if(matches.length>1||matches.some(x=>!parseManagedCron(x.l,action)))throw new ApiError('invalid','发现非标准 MyWrt 任务，不覆盖')
  if(remove){if(matches.length!==1)throw new ApiError('invalid','任务不存在');lines.splice(matches[0]!.i,1);return lines.join('\n')}
  if(matches.length){lines[matches[0]!.i]=next;return lines.join('\n')}
  if(raw.length&&!raw.endsWith('\n'))return raw+'\n'+next+'\n'
  return raw+next+'\n'
}
const plainCron=/^(\d{1,2})[ \t]+(\d{1,2})[ \t]+\*[ \t]+\*[ \t]+(\*|[0-6](?:,[0-6]){0,6})([ \t]+\S.*)$/
export function editableCronSchedule(line:string){
  if(line.includes('# mywrt-')||line.includes('\r')||line.includes('\0'))return null
  const m=line.match(plainCron)
  if(!m||Number(m[1])>59||Number(m[2])>23)return null
  const days=m[3]==='*'?[...everyDay]:m[3]!.split(',').map(Number)
  try{cronDays(days)}catch{return null}
  return {minute:Number(m[1]),hour:Number(m[2]),days}
}
export function editExistingSchedule(raw:string,line:number,hour:number,minute:number,days:readonly number[]){
  if(raw.length>65536||raw.includes('\0')||!Number.isInteger(line)||line<1||!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59)throw new ApiError('invalid','计划任务参数无效')
  const lines=raw.split('\n'),old=lines[line-1]
  if(!old||!editableCronSchedule(old))throw new ApiError('unsupported','仅允许修改已存在的简单每日或每周任务时间')
  const m=old.match(plainCron)!
  lines[line-1]=minute+' '+hour+' * * '+cronDays(days)+m[4]
  return lines.join('\n')
}
const disabledPrefix='# mywrt-paused-cron '
export function toggleExistingSchedule(raw:string,line:number,enable:boolean){
  if(raw.length>65536||raw.includes('\0')||!Number.isInteger(line)||line<1||typeof enable!=='boolean')throw new ApiError('invalid','计划任务参数无效')
  const lines=raw.split('\n'),old=lines[line-1]
  if(!old)throw new ApiError('invalid','任务不存在')
  if(enable){
    if(!old.startsWith(disabledPrefix)||!editableCronSchedule(old.slice(disabledPrefix.length)))throw new ApiError('unsupported','仅恢复 MyWrt 暂停的简单任务')
    lines[line-1]=old.slice(disabledPrefix.length)
  }else{
    if(!editableCronSchedule(old))throw new ApiError('unsupported','仅暂停标准简单任务')
    lines[line-1]=disabledPrefix+old
  }
  return lines.join('\n')
}
export function customCronLine(hour:number,minute:number,days:readonly number[],command:string){
  if(!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59||typeof command!=='string'||!command.trim()||command!==command.trim()||/[\x00-\x1f\x7f]/.test(command)||new TextEncoder().encode(command).length>2048||command.includes('# mywrt-'))throw new ApiError('invalid','请输入单行有效命令和执行时间')
  return minute+' '+hour+' * * '+cronDays(days)+' '+command
}
export function changeCustomCron(raw:string,line:number,action:'add'|'replace'|'delete',hour:number,minute:number,days:readonly number[],command:string){
  if(raw.length>65536||raw.includes('\0')||!['add','replace','delete'].includes(action))throw new ApiError('invalid','计划文件或操作无效')
  if(action==='add'){
    const next=customCronLine(hour,minute,days,command)
    if(raw.split('\n').includes(next))throw new ApiError('invalid','已有相同任务')
    const result=raw+(raw&&!raw.endsWith('\n')?'\n':'')+next+'\n'
    if(result.length>65536)throw new ApiError('invalid','计划文件过大')
    return result
  }
  const lines=raw.split('\n'),old=lines[line-1]
  if(!Number.isInteger(line)||line<1||!old||!editableCronSchedule(old.startsWith(disabledPrefix)?old.slice(disabledPrefix.length):old))throw new ApiError('unsupported','仅支持标准简单任务')
  if(action==='delete')lines.splice(line-1,1)
  else lines[line-1]=(old.startsWith(disabledPrefix)?disabledPrefix:'')+customCronLine(hour,minute,days,command)
  const result=lines.join('\n')
  if(result.length>65536)throw new ApiError('invalid','计划文件过大')
  return result
}
async function cronRevision(raw:string){
  if(!globalThis.crypto?.subtle)return ''
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
export function cronOverview(raw:string){
  if(raw.length>65536)throw new ApiError('invalid','计划任务文件过大')
  const rows:{line:number;schedule:string;recognized:boolean;managed?:CronAction;paused?:true;editable:ReturnType<typeof editableCronSchedule>}[]=[]
  for(const [i,line] of raw.split(/\r?\n/).entries()){
    const paused=line.startsWith(disabledPrefix)&&!!editableCronSchedule(line.slice(disabledPrefix.length))
    const s=(paused?line.slice(disabledPrefix.length):line).trim()
    if(!s||s.startsWith('#'))continue
    const parts=s.split(/\s+/)
    // Only display schedule fields. Command text may contain secrets.
    const valid=parts.length>=6&&parts.slice(0,5).every(v=>/^[0-9*?,\/-]{1,32}$/.test(v))
    const managed=(Object.keys(cronCommands) as CronAction[]).find(a=>{return !!parseManagedCron(s,a)})
    rows.push({line:i+1,schedule:valid?parts.slice(0,5).join(' '):'非标准任务或环境设置',recognized:valid,editable:editableCronSchedule(line),...(paused?{paused:true as const}:{}),...(managed?{managed}:{})})
  }
  return rows
}
export function createMaintenanceApi(client:ApiClient,tx:UciTransaction){
  const check=async()=>{
    const sid=client.currentSession
    if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
    const status=await client.callRead<Record<string,unknown>>('mywrt.update','status')
    if(status.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(status.state))||!noChanges(await client.callRead('uci','changes')))
      throw new ApiError('invalid','存在软件包操作或未提交配置')
    if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
    return sid
  }
  return {
    async speed(host:string,port:string,direction:'upload'|'download',rate:string){
      const params=speedArgs(host,port,direction,rate)
      return tx.guardUpdate(async()=>{
        const sid=await check(),command='/usr/bin/iperf3'
        if(!await client.checkAccess('ubus','file','exec')||!await client.checkAccess('file',command,'exec'))
          throw new ApiError('permission','iperf3 未获原生执行权限')
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        const result=await client.callWrite<{code?:unknown;stdout?:unknown}>('file','exec',{command,params},{timeout:20000})
        if(result.code!==0||typeof result.stdout!=='string'||result.stdout.length>131072)throw new ApiError('invalid','iperf3 不可用、检测失败或输出过大')
        let parsed:unknown
        try{parsed=JSON.parse(result.stdout)}catch{throw new ApiError('invalid','iperf3 JSON 格式无效')}
        return speedResult(parsed)
      })
    },
    async taskRevision(){
      if(!await client.checkAccess('file','/etc/crontabs/root','read'))throw new ApiError('permission','缺少原生计划任务读取权限')
      const r=await client.callRead<{data?:unknown}>('file','read',{path:'/etc/crontabs/root'})
      if(typeof r.data!=='string'||r.data.length>65536)throw new ApiError('invalid','计划任务数据无效')
      return cronRevision(r.data)
    },
    async tasks(){
      if(!await client.checkAccess('file','/etc/crontabs/root','read'))throw new ApiError('permission','缺少原生计划任务读取权限')
      const r=await client.callRead<{data?:unknown}>('file','read',{path:'/etc/crontabs/root'})
      if(typeof r.data!=='string')throw new ApiError('invalid','计划任务数据无效')
      const revision=await cronRevision(r.data)
      return cronOverview(r.data).map(row=>({...row,revision}))
    },
    async rescheduleTask(line:number,revision:string,hour:number,minute:number,days:readonly number[],toggle?:boolean,custom?:{action:'add'|'replace'|'delete';command:string}){
      return tx.guardUpdate(async()=>{
        const sid=await check(),path='/etc/crontabs/root',command='/etc/init.d/cron'
        if(!/^[0-9a-f]{64}$/.test(revision)||!await client.checkAccess('file',path,'read')||!await client.checkAccess('file',path,'write')||!await client.checkAccess('ubus','file','write')||!await client.checkAccess('ubus','file','exec')||!(await client.checkAccess('file',command+' reload','exec')||await client.checkAccess('file',command,'exec')))throw new ApiError('permission','需要可信 HTTPS 与原生计划任务权限')
        const read=async()=>{const r=await client.callRead<{data?:unknown}>('file','read',{path});if(typeof r.data!=='string')throw new ApiError('invalid','计划任务内容无效');return r.data}
        const before=await read()
        if(await cronRevision(before)!==revision)throw new ApiError('invalid','计划文件已变化，请重新读取')
        const st=await client.callRead<{type?:string;uid?:number;mode?:number}>('file','lstat',{path})
        if(st.type!=='file'||st.uid!==0||typeof st.mode!=='number'||(st.mode&0o7022)!==0)throw new ApiError('invalid','计划文件不是安全普通文件')
        const next=custom?changeCustomCron(before,line,custom.action,hour,minute,days,custom.command):toggle===undefined?editExistingSchedule(before,line,hour,minute,days):toggleExistingSchedule(before,line,toggle)
        if(next===before||await read()!==before||client.currentSession!==sid)throw new ApiError('invalid','任务未变化或已被其他会话修改')
        await client.callWrite('file','write',{path,data:next},{timeout:15000})
        if(await read()!==next||client.currentSession!==sid)throw new ApiError('invalid','写入结果不明确，请检查原生页面')
        const r=await client.callWrite<{code?:unknown}>('file','exec',{command,params:['reload']},{timeout:15000})
        if(r.code!==0||await read()!==next||client.currentSession!==sid)throw new ApiError('invalid','文件已写入但重载未核对')
        const updated=await cronRevision(next)
        return cronOverview(next).map(row=>({...row,revision:updated}))
      })
    },
    async changeTask(action:CronAction,hour:number,minute:number,remove:boolean,days:readonly number[]=everyDay){
      return tx.guardUpdate(async()=>{
        const sid=await check(),path='/etc/crontabs/root',command='/etc/init.d/cron'
        if(!await client.checkAccess('file',path,'read')||!await client.checkAccess('file',path,'write')||
          !await client.checkAccess('ubus','file','write')||!await client.checkAccess('ubus','file','exec')||
          !(await client.checkAccess('file',command+' reload','exec')||await client.checkAccess('file',command,'exec')))throw new ApiError('permission','缺少原生计划任务权限')
        const read=async()=>{const r=await client.callRead<{data?:unknown}>('file','read',{path});if(typeof r.data!=='string')throw new ApiError('invalid','计划任务内容无效');return r.data}
        if(!remove){
          const r=await client.callRead<Record<string,unknown>>('rc','list',{name:action,skip_running_check:true})
          if(!Object.hasOwn(r,action))throw new ApiError('unsupported','未安装指定计量服务')
        }
        const before=await read(),next=editManagedCron(before,action,hour,minute,remove,days)
        if(next===before||await read()!==before||client.currentSession!==sid)throw new ApiError('invalid','任务未变化或已被其他会话修改')
        await client.callWrite('file','write',{path,data:next},{timeout:15000})
        if(await read()!==next||client.currentSession!==sid)throw new ApiError('invalid','计划文件写入结果不明确，请检查原生页面')
        const r=await client.callWrite<{code?:unknown}>('file','exec',{command,params:['reload']},{timeout:15000})
        if(r.code!==0||await read()!==next)throw new ApiError('invalid','文件已写入但重载未核对，请检查原生页面')
        const revision=await cronRevision(next)
        return cronOverview(next).map(row=>({...row,revision}))
      })
    },
    async rebootAllowed(){return client.mode==='router'&&client.isAuthenticated&&await client.checkAccess('ubus','system','reboot')},
    async reboot(){
      return tx.guardUpdate(async()=>{
        const sid=await check()
        if(!await client.checkAccess('ubus','system','reboot'))throw new ApiError('permission','缺少原生重启权限')
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        await client.callWrite('system','reboot',{},{timeout:10000})
        // RPC acknowledgment means requested only, not confirmed reboot.
      })
    }
  }
}
