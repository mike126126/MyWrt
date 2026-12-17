import { describe,expect,it } from 'vitest'
import { parseHistory,parseHostAccounting } from '@/api/accounting'
import { safeFilePath,safeFileName,parseFileEntries,filePage } from '@/api/router-files'
import { exactDeltas } from '@/api/uci-transaction'
import { ipv4Dns,validDuration } from '@/api/network-config'
describe('Real accounting adapters and restricted file boundaries',()=>{
  it('uses actual vnStat bytes and does not fill missing hours',()=>{
    const raw={available:true,data:{interfaces:[{name:'eth0',traffic:{hour:[{timestamp:1730007200,rx:40,tx:5},{timestamp:1730000000,rx:10,tx:20}]}}]}}
    const res=parseHistory(raw,'eth0','hour')
    expect(res.available).toBe(true)
    expect(res.points).toEqual([{timestamp:1730000000000,rx:10,tx:20},{timestamp:1730007200000,rx:40,tx:5}])
    expect(parseHistory(raw,'eth1','hour').available).toBe(false)
    expect(parseHistory({available:false,reason:'vnstat-not-installed'},'eth0','hour').reason).toBe('vnstat-not-installed')
  })
  it('merges MAC records, keeps unknown MAC hosts distinct, refuses malformed counters',()=>{
    const columns=['ip','mac','conns','tx_bytes','rx_bytes']
    const data=[['192.168.1.10','02:00:00:00:00:01',3,10,50],['fd00::1','02:00:00:00:00:01',2,5,20],['192.168.1.11','00:00:00:00:00:00',1,1,1],['192.168.1.12','00:00:00:00:00:00',1,1,1]]
    const res=parseHostAccounting({available:true,data:{columns,data}})
    expect(res.rows[0]).toMatchObject({mac:'02:00:00:00:00:01',rx:70,tx:15,connections:5})
    expect(res.rows).toHaveLength(3)
    expect(parseHostAccounting({available:true,data:{columns,data:[['192.168.1.10','02:00:00:00:00:01',3,-1,50]]}}).available).toBe(false)
  })
  it('rejects traversal, special roots, malformed names and paths',()=>{
    expect(safeFilePath('/mnt/disk/docs')).toBe(true)
    for(const p of ['/etc/shadow','/mnt/../etc','/mnt//x','/mnt/x/../../etc','/mntx','/mnt/./x','/proc/kcore','/mnt/a\\b'])expect(safeFilePath(p)).toBe(false)
    expect(safeFileName('../x')).toBe(false)
    expect(parseFileEntries({entries:[{name:'..',type:'directory'},{name:'x',type:'file',size:3}]})).toEqual([{name:'x',type:'file',size:3}])
  })
  it('checks exact delta sequence for list values and independent scalar options',()=>{
    const expected=[['set','wan','peerdns','0'],['remove','wan','dns'],['list-add','wan','dns','1.1.1.1'],['list-add','wan','dns','8.8.8.8']]
    expect(exactDeltas({changes:{network:[...expected.slice(1),expected[0]]}},'network',expected)).toBe(true)
    expect(exactDeltas({changes:{network:[expected[0],expected[1],expected[3],expected[2]]}},'network',expected)).toBe(false)
    expect(exactDeltas({changes:{network:expected,firewall:[['set','x','enabled','0']]}},'network',expected)).toBe(false)
    expect(ipv4Dns('1.1.1.1')).toBe(true);expect(ipv4Dns('999.1.1.1')).toBe(false)
    expect(validDuration('12h')).toBe(true);expect(validDuration('99d')).toBe(false)
  })
})

it('pages all matching Harbor files without silently dropping entries after 500',()=>{
  const rows=Array.from({length:600},(_,i)=>({name:'file-'+String(i).padStart(3,'0'),type:'file',size:i}))
  expect(filePage(rows,'',12)).toMatchObject({count:600,pages:12,page:12})
  expect(filePage(rows,'file-599',1).rows[0]?.name).toBe('file-599')
  expect(filePage(rows,'',1,'size').rows[0]?.size).toBe(599)
})
