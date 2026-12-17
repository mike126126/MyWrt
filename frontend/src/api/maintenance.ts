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
export function cronOverview(raw:string){
  if(raw.length>65536)throw new ApiError('invalid','计划任务文件过大')
  const rows:{line:number;schedule:string;recognized:boolean}[]=[]
  for(const [i,line] of raw.split(/\r?\n/).entries()){
    const s=line.trim()
    if(!s||s.startsWith('#'))continue
    const parts=s.split(/\s+/)
    // Only display schedule fields. Command text may contain secrets.
    const valid=parts.length>=6&&parts.slice(0,5).every(v=>/^[0-9*?,\/-]{1,32}$/.test(v))
    rows.push({line:i+1,schedule:valid?parts.slice(0,5).join(' '):'非标准任务或环境设置',recognized:valid})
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
    async tasks(){
      if(!await client.checkAccess('file','/etc/crontabs/root','read'))throw new ApiError('permission','缺少原生计划任务读取权限')
      const r=await client.callRead<{data?:unknown}>('file','read',{path:'/etc/crontabs/root'})
      if(typeof r.data!=='string')throw new ApiError('invalid','计划任务数据无效')
      return cronOverview(r.data)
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
