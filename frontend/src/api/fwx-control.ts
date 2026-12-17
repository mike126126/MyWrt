import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,uciValues,type UciTransaction,type UciSection,type UciDelta} from './uci-transaction'
import {parseLeaseCandidates} from './reservations'
export type FwxMode='black'|'macwhite'|'appwhite'|'recordwhite'|'macsettings'|'appadv'|'record'
const normalize=(v:unknown)=>typeof v==='string'?v.toUpperCase():''
export const validFwxMac=(v:string)=>/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(v)&&v!=='00:00:00:00:00:00'&&!(parseInt(v.slice(0,2),16)&1)
export function parseFwxBlacklist(all:Record<string,UciSection>):string[]{
  const s=all.base
  if(!s||s['.type']!=='settings'||Object.keys(s).some(k=>!k.startsWith('.')&&k!=='mac_list'))throw new ApiError('unsupported','未识别到标准 FWX 黑名单结构')
  const raw=s.mac_list===undefined?[]:Array.isArray(s.mac_list)?s.mac_list:typeof s.mac_list==='string'?[s.mac_list]:null
  if(!raw||raw.length>256||raw.some(v=>!validFwxMac(normalize(v)))||new Set(raw.map(normalize)).size!==raw.length)throw new ApiError('unsupported','黑名单存在非标准或重复记录')
  return raw.map(normalize)
}
export function fwxListDeltas(before:UciSection,next:string[]):UciDelta[]{
  const out:UciDelta[]=[]
  if(Object.hasOwn(before,'mac_list'))out.push(['remove','base','mac_list'])
  for(const mac of next)out.push(['list-add','base','mac_list',mac])
  return out
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const settings={macsettings:'macfilter',appadv:'appfilter',record:'record'} as const
const white={macwhite:'macfilter_whitelist',appwhite:'appfilter_whitelist',recordwhite:'fwx_record'} as const
type SettingMode=keyof typeof settings
type WhiteMode=keyof typeof white
export function createFwxApi(client:ApiClient,tx:UciTransaction){
  const read=async(config:string,type?:string)=>uciValues(await client.callRead('uci','get',{config,...(type?{type}:{})}))
  const readFlag=async(mode:SettingMode)=>{
    const type=settings[mode],rows=await read('fwx',type),s=rows[type]
    if(s?.['.type']!==type||!['0','1'].includes(String(s.enable))||typeof s.enable!=='string')throw new ApiError('unsupported','未识别到标准 FWX '+type+' 开关')
    return s.enable==='1'
  }
  return {
    async blacklist(){
      // Probe both FWX's switch and known persisted blacklist schema; no
      // assumptions based solely on installed package names.
      const [all,enabled,leases]=await Promise.all([read('mac_blacklist'),readFlag('macsettings'),client.callRead('luci-rpc','getDHCPLeases',{family:4})])
      return {macs:parseFwxBlacklist(all),enabled,candidates:parseLeaseCandidates(leases),canWrite:await configPermissions(client,'mac_blacklist',['set','delete'])}
    },
    async changeBlacklist(before:string[],macInput:string,remove:boolean){
      return tx.run(async()=>{
        const mac=normalize(macInput)
        if(!validFwxMac(mac)||typeof remove!=='boolean')throw new ApiError('invalid','无效设备 MAC')
        const all=await read('mac_blacklist'),current=parseFwxBlacklist(all)
        if(!same(current,before)||current.includes(mac)!==remove)throw new ApiError('invalid','黑名单已变化，请重新读取')
        if(!remove){
          if(!await readFlag('macsettings'))throw new ApiError('invalid','FWX MAC 过滤未启用')
          const leases=parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))
          if(!leases.some(l=>l.mac===mac))throw new ApiError('invalid','只能添加具有唯一有效 DHCP 租约的设备')
        }
        const next=remove?current.filter(v=>v!==mac):[...current,mac]
        if(next.length>256)throw new ApiError('invalid','超过专用页面条目上限')
        return {config:'mac_blacklist',method:next.length?'set':'delete',
          args:next.length?{section:'base',values:{mac_list:next}}:{section:'base',option:'mac_list'},
          label:(remove?'移除':'添加')+' FWX 上网黑名单 '+mac,
          matches:raw=>exactDeltas(raw,'mac_blacklist',fwxListDeltas(all.base!,next)),
          verify:rows=>same(parseFwxBlacklist(rows),next)}
      })
    },
    async whitelist(mode:WhiteMode){
      if(!Object.hasOwn(white,mode))throw new ApiError('invalid','未知白名单')
      const rows=await read(white[mode])
      const list:string[]=[]
      for(const s of Object.values(rows)){
        const raw=mode==='recordwhite'&&s['.type']==='whitelist'?s.mac_list:s['.type']==='whitelist_mac'?s.mac:undefined
        const vals=Array.isArray(raw)?raw:[raw]
        for(const v of vals)if(validFwxMac(normalize(v)))list.push(normalize(v))
      }
      return [...new Set(list)].sort()
    },
    async setting(mode:SettingMode){
      if(!Object.hasOwn(settings,mode))throw new ApiError('invalid','未知过滤开关')
      return {enabled:await readFlag(mode),canWrite:await configPermissions(client,'fwx',['set'])}
    },
    async changeSetting(mode:SettingMode,before:boolean,enabled:boolean){
      return tx.run(async()=>{
        if(!Object.hasOwn(settings,mode)||typeof before!=='boolean'||typeof enabled!=='boolean'||before===enabled||await readFlag(mode)!==before)
          throw new ApiError('invalid','开关已变化或无有效变更')
        const section=settings[mode],value=enabled?'1':'0'
        return {config:'fwx',verifyType:section,method:'set',args:{section,values:{enable:value}},label:'FWX '+section+' '+(enabled?'开启':'关闭'),
          matches:raw=>exactDeltas(raw,'fwx',[['set',section,'enable',value]]),
          verify:rows=>rows[section]?.['.type']===section&&rows[section]?.enable===value}
      })
    }
  }
}
