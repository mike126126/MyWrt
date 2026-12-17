import { ApiError } from './errors'

const MAX_COMPRESSED=32*1024*1024
const MAX_EXPANDED=64*1024*1024
const MAX_ENTRIES=4096
export interface BackupEntry { path:string; size:number; directory:boolean }
const invalid=(message:string):never=>{throw new ApiError('invalid',message)}
function octal(v:Uint8Array):number{
  const s=String.fromCharCode(...v).replace(/\0.*$/,'').trim()
  if(!/^[0-7]+$/.test(s))return invalid('不支持的 tar 数值字段')
  const n=Number.parseInt(s,8)
  if(!Number.isSafeInteger(n)||n<0)return invalid('tar 数值超出范围')
  return n
}
function field(v:Uint8Array):string{
  const zero=v.indexOf(0)
  try{return new TextDecoder('utf-8',{fatal:true}).decode(zero<0?v:v.subarray(0,zero))}
  catch{return invalid('不支持的备份文件名编码')}
}
// Conservative inspection only: never extract, upload or restore an archive.
export function inspectTar(bytes:Uint8Array):BackupEntry[]{
  if(bytes.length>MAX_EXPANDED||bytes.length%512!==0)return invalid('备份长度异常')
  const result:BackupEntry[]=[], seen=new Set<string>()
  let offset=0
  while(offset+512<=bytes.length){
    const h=bytes.subarray(offset,offset+512)
    if(h.every(x=>x===0)){
      if(offset+1024>bytes.length||!bytes.subarray(offset).every(x=>x===0))return invalid('tar 结束标记异常')
      if(!result.some(x=>!x.directory))return invalid('备份没有普通文件')
      return result
    }
    if(result.length>=MAX_ENTRIES)return invalid('备份条目超出上限')
    const checksum=octal(h.subarray(148,156))
    let sum=0
    for(let i=0;i<512;i++)sum+=i>=148&&i<156?32:h[i]!
    if(sum!==checksum)return invalid('tar 文件头校验失败')
    const type=h[156]
    if(type!==0&&type!==48&&type!==53)return invalid('包含链接、扩展头或特殊文件；无法执行专用预检，请使用原生 LuCI 核验')
    const prefix=field(h.subarray(345,500))
    const name=field(h.subarray(0,100))
    const path=(prefix?prefix+'/'+name:name).replace(/^\.\//,'').replace(/\/$/,'')
    if(!path||path.length>512||path.startsWith('/')||/[\x00-\x1f\x7f\\]/.test(path)||path.split('/').some(s=>!s||s==='.'||s==='..')||seen.has(path))return invalid('备份含不安全或重复路径')
    const size=octal(h.subarray(124,136))
    if(type===53&&size!==0)return invalid('目录条目大小异常')
    const next=offset+512+Math.ceil(size/512)*512
    if(next>bytes.length)return invalid('备份内容截断')
    seen.add(path);result.push({path,size,directory:type===53});offset=next
  }
  return invalid('备份缺少完整结束标记')
}
export async function inspectBackup(blob:Blob,signal?:AbortSignal):Promise<BackupEntry[]>{
  if(!blob.size||blob.size>MAX_COMPRESSED)return invalid('仅支持 32 MiB 以内的 gzip 备份')
  if(typeof DecompressionStream==='undefined')throw new ApiError('unsupported','当前浏览器不支持本地 gzip 预检')
  const reader=blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const chunks:Uint8Array[]=[];let size=0
  const abort=()=>{void reader.cancel().catch(()=>{})}
  signal?.addEventListener('abort',abort,{once:true})
  try{
    while(true){
      if(signal?.aborted)throw new ApiError('aborted','检查已取消')
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>MAX_EXPANDED)return invalid('解压数据超过 64 MiB 安全上限')
      chunks.push(value)
    }
    if(signal?.aborted)throw new ApiError('aborted','检查已取消')
    const bytes=new Uint8Array(size);let offset=0
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
    return inspectTar(bytes)
  }finally{signal?.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});reader.releaseLock()}
}
