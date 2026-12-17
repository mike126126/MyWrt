import {it,expect} from 'vitest'
import {onlineCatalog,onlineStatus} from '@/api/fwx-online'
it('projects actual FWX update status and catalog without credentials',()=>{
 const wrap=(data:unknown)=>({code:2000,data})
 const rows=onlineCatalog(wrap({files:[{id:'abc',version:'1',lang:'cn',md5:'a'.repeat(32),count:5,free:1,token:'secret'}]}))
 expect(rows[0]).toMatchObject({id:'abc',free:true,count:5})
 expect(JSON.stringify(rows)).not.toContain('secret')
 expect(onlineStatus(wrap({state:'running',stage:'downloading',id:'abc',download_total:100,download_now:50}))).toMatchObject({state:'running',total:100,downloaded:50})
 expect(()=>onlineStatus(wrap({state:'unknown',stage:'idle'}))).toThrow()
})
