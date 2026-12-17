import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,uciValues,type UciSection,type UciTransaction} from './uci-transaction'

const list=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):typeof v==='string'?v.split(/\s+/).filter(Boolean):[]
const str=(v:unknown)=>typeof v==='string'?v:''
const bool=(v:unknown)=>v==='1'?true:v==='0'?false:null
const nameOk=(v:string)=>/^[A-Za-z0-9_]{1,64}$/.test(v)
export function validSsid(v:string):boolean{
  return v.trim().length>0&&new TextEncoder().encode(v).length<=32&&!/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(v)
}
export interface WirelessRow {section:string;ssid:string;device:string;networks:string[];mode:string;disabled:boolean|null;hidden:boolean|null;isolated:boolean|null;editable:boolean;guest:boolean}
export function projectWireless(rows:Record<string,UciSection>):WirelessRow[]{
  return Object.entries(rows).filter(([,s])=>s['.type']==='wifi-iface').map(([section,s])=>{
    const networks=list(s.network)
    return {section,ssid:str(s.ssid),device:str(s.device),networks,mode:str(s.mode),
      disabled:bool(s.disabled),hidden:bool(s.hidden),isolated:bool(s.isolate),
      guest:networks.length===1&&networks[0]==='guest',
      editable:nameOk(section)&&s.mode==='ap'&&validSsid(str(s.ssid))&&nameOk(str(s.device))&&networks.length===1&&
        ['lan','guest'].includes(networks[0]??'')&&(s.disabled===undefined||s.disabled==='0')&&
        (s.hidden===undefined||bool(s.hidden)!==null)&&
        (s.isolate===undefined||bool(s.isolate)!==null)}
  })
}
export function createWirelessApi(client:ApiClient,tx:UciTransaction){
  const read=async()=>uciValues(await client.callRead('uci','get',{config:'wireless',type:'wifi-iface'}))
  return {
    async read(){
      const rows=projectWireless(await read())
      return {rows,canWrite:await configPermissions(client,'wireless',['set'])}
    },
    async edit(before:WirelessRow,ssid:string,hidden:boolean,isolate:boolean){
      return tx.run(async()=>{
        if(!validSsid(ssid)||typeof hidden!=='boolean'||typeof isolate!=='boolean')
          throw new ApiError('invalid','SSID 必须为 1–32 UTF-8 字节且不含控制字符')
        const all=await read()
        const row=projectWireless(all).find(r=>r.section===before.section)
        if(!row?.editable||!before.editable||JSON.stringify(row)!==JSON.stringify(before))
          throw new ApiError('invalid','无线接口已变化或不支持编辑，请重新读取')
        const device=all[row.section]!.device,network=all[row.section]!.network
        if(!row.guest&&isolate!==(row.isolated===true))throw new ApiError('invalid','仅允许调整现有 guest 接口的客户端隔离')
        const values:Record<string,string>={}
        if(ssid!==row.ssid)values.ssid=ssid
        if(hidden!==(row.hidden===true))values.hidden=hidden?'1':'0'
        if(row.guest&&isolate!==(row.isolated===true))values.isolate=isolate?'1':'0'
        if(!Object.keys(values).length)throw new ApiError('invalid','没有配置变化')
        return {config:'wireless',verifyType:'wifi-iface',method:'set',args:{section:row.section,values},
          label:'无线接口 '+row.section+' · '+ssid,
          matches:raw=>exactDeltas(raw,'wireless',Object.entries(values).map(([k,v])=>['set',row.section,k,v])),
          verify:rows=>{const s=rows[row.section];return !!s&&s['.type']==='wifi-iface'&&s.mode==='ap'&&s.device===device&&
            JSON.stringify(s.network)===JSON.stringify(network)&&Object.entries(values).every(([k,v])=>s[k]===v)}}
      })
    }
  }
}
