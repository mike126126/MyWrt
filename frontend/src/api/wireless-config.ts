import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,uciValues,type UciSection,type UciTransaction,type UciDelta} from './uci-transaction'
import {validFwxMac} from './fwx-control'
import {parseLeaseCandidates} from './reservations'

const list=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):typeof v==='string'?v.split(/\s+/).filter(Boolean):[]
const str=(v:unknown)=>typeof v==='string'?v:''
const bool=(v:unknown)=>v==='1'?true:v==='0'?false:null
const nameOk=(v:string)=>/^[A-Za-z0-9_]{1,64}$/.test(v)
export function validSsid(v:string):boolean{
  return v.trim().length>0&&new TextEncoder().encode(v).length<=32&&!/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(v)
}
export const validWifiKey=(v:string)=>/^[\x20-\x7e]{8,63}$/.test(v)||/^[a-fA-F0-9]{64}$/.test(v)
const supportedEncryption=(v:unknown)=>['psk2','sae','sae-mixed'].includes(str(v))
export interface WirelessRow {section:string;ssid:string;device:string;networks:string[];mode:string;disabled:boolean|null;hidden:boolean|null;isolated:boolean|null;editable:boolean;guest:boolean;encryption:string;keyEditable:boolean}
export function projectWireless(rows:Record<string,UciSection>):WirelessRow[]{
  return Object.entries(rows).filter(([,s])=>s['.type']==='wifi-iface').map(([section,s])=>{
    const networks=list(s.network)
    return {section,ssid:str(s.ssid),device:str(s.device),networks,mode:str(s.mode),
      disabled:bool(s.disabled),hidden:bool(s.hidden),isolated:bool(s.isolate),
      guest:networks.length===1&&networks[0]==='guest',encryption:str(s.encryption),keyEditable:supportedEncryption(s.encryption)&&typeof s.key==='string',
      editable:nameOk(section)&&s.mode==='ap'&&validSsid(str(s.ssid))&&nameOk(str(s.device))&&networks.length===1&&
        ['lan','guest'].includes(networks[0]??'')&&(s.disabled===undefined||s.disabled==='0')&&
        (s.hidden===undefined||bool(s.hidden)!==null)&&
        (s.isolate===undefined||bool(s.isolate)!==null)}
  })
}
export function projectMacAccess(s:UciSection){
  const mode=s.macfilter===undefined||s.macfilter==='disable'?'disable':s.macfilter==='deny'?'deny':s.macfilter==='allow'?'allow':'unknown'
  const macs=Array.isArray(s.maclist)?s.maclist:typeof s.maclist==='string'?[s.maclist]:s.maclist===undefined?[]:null
  if(!macs||macs.length>128||macs.some(m=>typeof m!=='string'||!validFwxMac(m.toUpperCase()))||new Set(macs.map(m=>String(m).toUpperCase())).size!==macs.length)return {mode:'unknown',macs:[] as string[]}
  return {mode,macs:macs.map(m=>String(m).toUpperCase())}
}
export function supportedChannels(raw:unknown,band:string){
  const rows=(raw as {results?:unknown}|null)?.results
  if(!Array.isArray(rows)||rows.length>256)return []
  const result=new Set<string>()
  for(const r of rows){
    if(!r||typeof r.channel!=='number'||!Number.isInteger(r.channel)||r.channel<1||r.channel>233||typeof r.mhz!=='number'||r.restricted!==false)continue
    // 20 MHz only; exclude DFS and special 5 GHz ranges. The kernel's current
    // regulatory result must explicitly permit use; never change country here.
    if(Array.isArray(r.flags)&&r.flags.some((f:unknown)=>['NO_20MHZ','NO_IR','INDOOR_ONLY','NO_HE'].includes(String(f).toUpperCase())))continue
    if(band==='2g'&&r.channel<=13&&r.mhz===2407+5*r.channel)result.add(String(r.channel))
    if(band==='5g'&&[36,40,44,48,149,153,157,161,165].includes(r.channel)&&r.mhz===5000+5*r.channel&&r.band===5&&Array.isArray(r.flags)&&r.flags.every((f:unknown)=>['NO_10MHZ','NO_HT40+','NO_HT40-','NO_80MHZ','NO_160MHZ'].includes(String(f).toUpperCase())))result.add(String(r.channel))
  }
  return [...result].sort((a,b)=>Number(a)-Number(b))
}
export function supportedWidths(raw:unknown,band:string,mode:string){
  const modes=(raw as {htmodes?:unknown}|null)?.htmodes
  if(!Array.isArray(modes)||modes.length>64||!['2g','5g','6g'].includes(band))return []
  const family=mode.match(/^(HT|VHT|HE|EHT)(?:20|40|80|160|320)$/)?.[1]
  if(!family||band==='6g'&&!['HE','EHT'].includes(family)||band==='2g'&&family==='VHT')return []
  const widths=band==='2g'||family==='HT'?[20,40]:band==='6g'&&family==='EHT'?[20,40,80,160,320]:[20,40,80,160]
  return widths.map(w=>family+w).filter(v=>modes.includes(v))
}
export function roamingProjection(s:UciSection){
  const flags=['ieee80211k','rrm_neighbor_report','rrm_beacon_report','bss_transition'] as const
  const known=flags.every(k=>s[k]===undefined||s[k]==='0'||s[k]==='1')
  return {k:s.ieee80211k==='1',neighbor:s.rrm_neighbor_report==='1',beacon:s.rrm_beacon_report==='1',v:s.bss_transition==='1',ft:s.ieee80211r==='1',known}
}
export function createWirelessApi(client:ApiClient,tx:UciTransaction){
  const read=async()=>uciValues(await client.callRead('uci','get',{config:'wireless',type:'wifi-iface'}))
  return {
    async read(){
      const rows=projectWireless(await read())
      return {rows,canWrite:await configPermissions(client,'wireless',['set'])}
    },
    async access(){
      const all=await read(),r=projectWireless(all)
      return {rows:r.filter(x=>x.editable).map(x=>({section:x.section,ssid:x.ssid,...projectMacAccess(all[x.section]!)})),
        candidates:parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4})),canWrite:await configPermissions(client,'wireless',['set','delete'])}
    },
    async changeAccess(section:string,before:string[],macInput:string,remove:boolean){
      return tx.run(async()=>{
        const all=await read(),s=all[section],row=projectWireless(all).find(r=>r.section===section)
        const mac=macInput.toUpperCase()
        if(!s||!row?.editable||!validFwxMac(mac)||typeof remove!=='boolean')throw new ApiError('invalid','无线接口或 MAC 无效')
        const access=projectMacAccess(s)
        if(!['deny','disable'].includes(access.mode)||JSON.stringify(before)!==JSON.stringify(access.macs)||access.macs.includes(mac)!==remove||
          (access.mode==='disable'&&access.macs.length))throw new ApiError('unsupported','仅支持现有空关闭列表或明确拒绝列表，保留允许列表及非标准规则')
        if(!remove&&!(parseLeaseCandidates(await client.callRead('luci-rpc','getDHCPLeases',{family:4}))).some(r=>r.mac===mac))throw new ApiError('invalid','目标没有唯一有效租约')
        const next=remove?access.macs.filter(m=>m!==mac):[...access.macs,mac]
        if(next.length>128)throw new ApiError('invalid','拒绝列表过大')
        const values:Record<string,string|string[]>={macfilter:'deny',maclist:next},delta:UciDelta[]=[]
        if(s.macfilter!=='deny')delta.push(['set',section,'macfilter','deny'])
        if(s.maclist!==undefined)delta.push(['remove',section,'maclist'])
        for(const m of next)delta.push(['list-add',section,'maclist',m])
        return {config:'wireless',verifyType:'wifi-iface',method:next.length?'set':'delete',args:next.length?{section,values}:{section,option:'maclist'},
          label:'无线拒绝列表 '+row.ssid,
          matches:raw=>exactDeltas(raw,'wireless',delta),
          verify:rows=>{const r=rows[section];if(!r)return false;const p=projectMacAccess(r);return p.mode==='deny'&&JSON.stringify(p.macs)===JSON.stringify(next)}}
      })
    },
    async radios(){
      const rows=uciValues(await client.callRead('uci','get',{config:'wireless',type:'wifi-device'}))
      return {rows:Object.entries(rows).filter(([k,s])=>nameOk(k)&&s['.type']==='wifi-device').map(([section,s])=>({section,band:str(s.band),channel:str(s.channel),htmode:str(s.htmode),country:str(s.country),disabled:bool(s.disabled)})),canWrite:await configPermissions(client,'wireless',['set'])}
    },
    async channels(section:string){
      if(!nameOk(section))throw new ApiError('invalid','无效射频')
      const s=uciValues(await client.callRead('uci','get',{config:'wireless',type:'wifi-device'}))[section]
      if(!s||s['.type']!=='wifi-device'||s.type!=='mac80211'||!['2g','5g'].includes(str(s.band))||!['HT20','VHT20','HE20','EHT20','NOHT'].includes(str(s.htmode))||!/^[A-Z]{2}$/.test(str(s.country))||s.country==='00')return []
      if(!await client.checkAccess('ubus','iwinfo','freqlist'))return []
      return supportedChannels(await client.callRead('iwinfo','freqlist',{device:section}),str(s.band))
    },
    async radioAdvanced(section:string){
      const rows=uciValues(await client.callRead('uci','get',{config:'wireless',type:'wifi-device'})),s=rows[section]
      if(!nameOk(section)||!s||s['.type']!=='wifi-device'||s.type!=='mac80211'||!['2g','5g','6g'].includes(str(s.band))||! /^[A-Z]{2}$/.test(str(s.country))||s.country==='00')return {widths:[] as string[],dfs:null as boolean|null,auto:false}
      const band=str(s.band),ap=Object.values(await read()).filter(v=>v.device===section&&v.disabled!=='1')
      if(band==='6g'&&(!ap.length||ap.some(v=>v.mode!=='ap'||v.encryption!=='sae'||v.ieee80211w!=='2')))return {widths:[] as string[],dfs:null as boolean|null,auto:false}
      if(!await client.checkAccess('ubus','iwinfo','info'))return {widths:[] as string[],dfs:null as boolean|null,auto:false}
      const info=await client.callRead('iwinfo','info',{device:section})
      return {widths:supportedWidths(info,band,str(s.htmode)),dfs:band==='5g'?bool(s.acs_exclude_dfs):null,auto:s.channel==='auto'}
    },
    async setRadio(section:string,disabled:boolean,autoChannel:boolean,fixedChannel='',width='',excludeDfs:boolean|null=null){
      return tx.run(async()=>{
        if(!nameOk(section)||typeof disabled!=='boolean'||typeof autoChannel!=='boolean')throw new ApiError('invalid','无效射频设置')
        const rows=uciValues(await client.callRead('uci','get',{config:'wireless',type:'wifi-device'})),s=rows[section]
        if(!s||s['.type']!=='wifi-device'||s.type!=='mac80211'||(s.disabled!==undefined&&bool(s.disabled)===null))throw new ApiError('unsupported','仅支持现有标准 mac80211 射频')
        const values:Record<string,string>={}
        if(disabled!==(s.disabled==='1'))values.disabled=disabled?'1':'0'
        if(fixedChannel){if(autoChannel||!(await this.channels(section)).includes(fixedChannel))throw new ApiError('unsupported','信道不在当前射频支持范围');if(s.channel!==fixedChannel)values.channel=fixedChannel}
        if(autoChannel&&s.channel!=='auto')values.channel='auto'
        if(width||excludeDfs!==null){
          const adv=await this.radioAdvanced(section)
          if(fixedChannel||(!autoChannel&&!adv.auto))throw new ApiError('unsupported','高级带宽/DFS 策略仅支持自动信道，由原生驱动执行监管检查')
          if(width){if(!adv.widths.includes(width))throw new ApiError('unsupported','带宽不在当前无线制式的硬件能力内');if(s.htmode!==width)values.htmode=width}
          if(excludeDfs!==null){if(typeof excludeDfs!=='boolean'||adv.dfs===null)throw new ApiError('unsupported','仅修改现有明确保存的 5 GHz DFS 自动选频策略');if(adv.dfs!==excludeDfs)values.acs_exclude_dfs=excludeDfs?'1':'0'}
        }
        if(!Object.keys(values).length)throw new ApiError('invalid','没有配置变化')
        return {config:'wireless',verifyType:'wifi-device',method:'set',args:{section,values},label:'无线射频 '+section,
          matches:raw=>exactDeltas(raw,'wireless',Object.entries(values).map(([k,v])=>['set',section,k,v])),
          verify:rows=>rows[section]?.['.type']==='wifi-device'&&Object.entries(values).every(([k,v])=>rows[section]?.[k]===v)}
      })
    },
    async guestOptions(){
      const [network,firewall,dhcp,radios,ifs]=await Promise.all([
        client.callRead('uci','get',{config:'network',type:'interface'}),client.callRead('uci','get',{config:'firewall',type:'zone'}),
        client.callRead('uci','get',{config:'dhcp',type:'dhcp'}),client.callRead('uci','get',{config:'wireless',type:'wifi-device'}),read()
      ])
      const n=uciValues(network),f=uciValues(firewall),d=uciValues(dhcp),r=uciValues(radios)
      const zones=Object.values(f).filter(s=>list(s.network).includes('guest'))
      const dh=Object.values(d).filter(s=>s.interface==='guest')
      const guest=n.guest
      const ready=guest?.['.type']==='interface'&&guest.proto==='static'&&!!str(guest.ipaddr)&&zones.length===1&&
        zones[0]?.name==='guest'&&list(zones[0]?.network).length===1&&zones[0]?.input==='REJECT'&&zones[0]?.forward==='REJECT'&&dh.length===1&&dh[0]?.ignore!=='1'&&
        !Object.values(ifs).some(s=>list(s.network).includes('guest'))
      return {ready,radios:Object.entries(r).filter(([k,s])=>nameOk(k)&&s['.type']==='wifi-device'&&s.type==='mac80211'&&s.disabled!=='1').map(([k])=>k),canWrite:await configPermissions(client,'wireless',['add','delete'])}
    },
    async createGuest(device:string,ssid:string,key:string){
      return tx.run(async()=>{
        if(!nameOk(device)||!validSsid(ssid)||!validWifiKey(key))throw new ApiError('invalid','访客无线名称或密码无效')
        const options=await this.guestOptions()
        if(!options.ready||!options.radios.includes(device))throw new ApiError('unsupported','必须已有独立 guest 网络、防火墙区域与 DHCP，且尚无访客 AP')
        const all=await read(),section='mywrt_guest_'+device
        if(Object.hasOwn(all,section))throw new ApiError('invalid','接口名称已存在')
        const values={device,network:'guest',mode:'ap',ssid,encryption:'psk2',key,isolate:'1',hidden:'0',disabled:'0'}
        return {config:'wireless',verifyType:'wifi-iface',method:'add',args:{type:'wifi-iface',name:section,values},label:'新增访客 AP '+ssid,
          matches:raw=>['set','add'].some(cmd=>exactDeltas(raw,'wireless',[[cmd,section,'wifi-iface'],...Object.entries(values).map(([k,v])=>['set',section,k,v])])),
          verify:rows=>rows[section]?.['.type']==='wifi-iface'&&Object.entries(values).every(([k,v])=>rows[section]?.[k]===v)}
      })
    },
    async roaming(){
      const all=await read(),rows=projectWireless(all)
      const pkg=await client.callRead<{packages?:{name?:string}[]}>('mywrt','packages')
      const full=Array.isArray(pkg.packages)&&pkg.packages.some(p=>['wpad','wpad-openssl','wpad-mbedtls','wpad-wolfssl','hostapd','hostapd-openssl','hostapd-mbedtls','hostapd-wolfssl'].includes(p.name??''))
      return {rows:rows.filter(r=>r.editable&&r.networks[0]==='lan'&&r.keyEditable).map(r=>({section:r.section,ssid:r.ssid,...roamingProjection(all[r.section]!)})),full,canWrite:full&&await configPermissions(client,'wireless',['set'])}
    },
    async setRoaming(section:string,before:ReturnType<typeof roamingProjection>,k:boolean,v:boolean){
      return tx.run(async()=>{
        const current=await this.roaming(),s=(await read())[section],r=current.rows.find(r=>r.section===section)
        if(!current.canWrite||!r||!s||!r.known||typeof k!=='boolean'||typeof v!=='boolean'||JSON.stringify(roamingProjection(s))!==JSON.stringify(before))throw new ApiError('unsupported','需要完整 hostapd/wpad、标准 AP 和已核对的漫游配置')
        const values={ieee80211k:k?'1':'0',rrm_neighbor_report:k?'1':'0',rrm_beacon_report:k?'1':'0',bss_transition:v?'1':'0'}
        const delta=Object.entries(values).filter(([key,val])=>s[key]!==val)
        if(!delta.length)throw new ApiError('invalid','没有变化')
        return {config:'wireless',verifyType:'wifi-iface',method:'set',args:{section,values:Object.fromEntries(delta)},label:'无线 802.11k/v '+section,
          matches:raw=>exactDeltas(raw,'wireless',delta.map(([key,val])=>['set',section,key,val])),verify:rows=>rows[section]?.['.type']==='wifi-iface'&&Object.entries(values).every(([key,val])=>rows[section]?.[key]===val)&&rows[section]?.ieee80211r===s.ieee80211r}
      })
    },
    async setApEnabled(section:string,before:boolean,next:boolean){
      return tx.run(async()=>{
        const all=await read(),s=all[section]
        if(!nameOk(section)||!s||s['.type']!=='wifi-iface'||s.mode!=='ap'||!validSsid(str(s.ssid))||!nameOk(str(s.device))||list(s.network).length!==1||!['lan','guest'].includes(list(s.network)[0]??'')||(s.disabled!==undefined&&bool(s.disabled)===null)||typeof before!=='boolean'||typeof next!=='boolean'||before===next||before!==(s.disabled!=='1'))throw new ApiError('unsupported','仅支持现有标准 LAN/guest AP 启停')
        const value=next?'0':'1'
        return {config:'wireless',verifyType:'wifi-iface',method:'set',args:{section,values:{disabled:value}},label:'无线 AP '+(next?'启用':'停用'),
          matches:raw=>exactDeltas(raw,'wireless',[['set',section,'disabled',value]]),verify:rows=>rows[section]?.['.type']==='wifi-iface'&&rows[section]?.disabled===value}
      })
    },
    async edit(before:WirelessRow,ssid:string,hidden:boolean,isolate:boolean,key='',encryption=''){
      return tx.run(async()=>{
        if(!validSsid(ssid)||typeof hidden!=='boolean'||typeof isolate!=='boolean')
          throw new ApiError('invalid','SSID 必须为 1–32 UTF-8 字节且不含控制字符')
        const all=await read()
        const row=projectWireless(all).find(r=>r.section===before.section)
        if(!row?.editable||!before.editable||JSON.stringify(row)!==JSON.stringify(before))
          throw new ApiError('invalid','无线接口已变化或不支持编辑，请重新读取')
        const device=all[row.section]!.device,network=all[row.section]!.network,oldEncryption=all[row.section]!.encryption
        if(!row.guest&&isolate!==(row.isolated===true))throw new ApiError('invalid','仅允许调整现有 guest 接口的客户端隔离')
        const values:Record<string,string>={}
        if(ssid!==row.ssid)values.ssid=ssid
        if(hidden!==(row.hidden===true))values.hidden=hidden?'1':'0'
        if(row.guest&&isolate!==(row.isolated===true))values.isolate=isolate?'1':'0'
        const chosen=encryption||row.encryption
        if(chosen!==row.encryption){const radios=uciValues(await client.callRead('uci','get',{config:'wireless',type:'wifi-device'}));if(!radios[row.device]||radios[row.device]?.band==='6g')throw new ApiError('unsupported','6 GHz 或未知射频的加密切换保留原生配置')}
        if(chosen!==row.encryption){if(!row.keyEditable||!supportedEncryption(chosen)||!key)throw new ApiError('invalid','切换个人加密模式必须输入新的合法密码');values.encryption=chosen}
        if(key){
          if(!row.keyEditable||!validWifiKey(key)||(chosen!=='psk2'&&key.length===64))throw new ApiError('invalid','仅支持现有 WPA2/WPA3 个人模式的合法新密码')
          if(all[row.section]!.key!==key)values.key=key
        }
        if(!Object.keys(values).length)throw new ApiError('invalid','没有配置变化')
        return {config:'wireless',verifyType:'wifi-iface',method:'set',args:{section:row.section,values},
          label:'无线接口 '+row.section+' · '+ssid,
          matches:raw=>exactDeltas(raw,'wireless',Object.entries(values).map(([k,v])=>['set',row.section,k,v])),
          verify:rows=>{const s=rows[row.section];return !!s&&s['.type']==='wifi-iface'&&s.mode==='ap'&&s.device===device&&s.encryption===(values.encryption??oldEncryption)&&
            JSON.stringify(s.network)===JSON.stringify(network)&&Object.entries(values).every(([k,v])=>s[k]===v)}}
      })
    }
  }
}
