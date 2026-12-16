// Prototype data stays in this tab. No router requests.
const toolsById={}, groups=[], values={}, collections={}
const tones=['#2165f5','#087f81','#7353d5','#b76516','#4b638b']
function group(tab,title,icon,tone,items){
 const g={tab,title,icon,tone:tones[tone],items:[]}
 groups.push(g)
 for(const [id,name,hint,mode,data] of items){
  const tool={id,name,hint,mode,data,g}
  toolsById[id]=tool;g.items.push(tool)
 }
}
const yes=['开启','关闭'],week=['每天','工作日','周末'],client=devices
group(0,'流量与会话',13,0,[
 ['traffic','流量统计','今日流量、历史趋势与上下行分布','report',['下载','上传']],
 ['ranking','终端排行','按设备查看流量占用','report',devices.slice(0,6)],
 ['category','应用分类统计','视频、游戏、办公等流量占比','report',['在线视频','办公协作','网页浏览','即时通信','游戏']],
 ['sessions','全局会话数','连接总数与协议分布','report',['TCP','UDP','其他协议']],
 ['peruser','用户会话','活跃连接、历史会话与终端详情','report',devices.slice(0,6)],
 ['panel','仪表盘设置','调整概览卡片的显示与隐藏','form',{'系统状态':yes,'在线设备':yes,'快捷操作':yes}]
])
group(1,'家长控制',12,2,[
 ['black','上网黑名单','暂停或恢复指定设备上网','black'],
 ['mac','MAC 过滤规则','按终端和时段控制上网','rules',{设备:client,日期:week,开始:'21:00',结束:'07:00',动作:['禁止上网','允许上网']}],
 ['macwhite','MAC 过滤白名单','不受 MAC 过滤限制的设备','rules',{设备:client}],
 ['macsettings','MAC 过滤设置','总开关与默认策略','form',{状态:yes,默认策略:['允许','拒绝']}],
 ['appfilter','应用过滤规则','按设备、应用和时间段限制使用','rules',{设备:client,应用:['短视频','网络游戏','在线视频','社交聊天','购物','直播'],日期:week,开始:'19:00',结束:'22:00'}],
 ['appwhite','应用过滤白名单','排除指定终端','rules',{设备:client}],
 ['appadv','应用过滤设置','过滤开关与规则模式','form',{状态:yes,模式:['阻止所选应用','仅允许所选应用']}]
])
group(1,'终端与记录',8,1,[
 ['bind','静态 IP 分配','固定设备的局域网地址','rules',{设备:client,'IPv4 地址':'192.168.88.101'}],
 ['history','上下线记录','按终端查看接入与离线时间','log'],
 ['visits','应用记录','实时活动与历史访问','log'],
 ['record','上网记录设置','记录范围和保存周期','form',{状态:yes,记录范围:['全部设备','仅受控设备'],保存周期:['7 天','30 天','90 天']}],
 ['recordwhite','记录白名单','排除无需记录的设备','rules',{设备:client}]
])
group(1,'答题上网',10,3,[
 ['exam','答题规则','选择终端、题库和奖励上网时长','rules',{设备:client,题库:['基础算术','英文词汇'],达标题数:'5',奖励分钟:'30'}],
 ['quiz','题库管理','查看、新增与编辑题目','rules',{题库:['基础算术','英文词汇'],题目:'8 + 7 = ?',答案:'15'}],
 ['scores','答题记录','答题结果与放行时间','log'],
 ['wrong','错题集','回顾错误答案和正确答案','log'],
 ['examadv','答题高级设置','答题开关、重试间隔和记录存储','form',{状态:['关闭','开启'],重试间隔:['5 分钟','10 分钟','30 分钟'],存储:['内存','本地磁盘']}]
])
group(2,'网络接口',2,0,[
 ['wan','互联网 · WAN','上网协议与 DNS','edit',['协议','DNS']],
 ['lan','局域网 · LAN','路由器地址与子网掩码','edit',['局域网地址','子网掩码']],
 ['mode','工作模式','路由模式与旁路模式','form',{模式:['路由模式','旁路模式','桥接模式']}],
 ['dhcp','DHCP 服务','地址池、租期与网关','form',{状态:yes,起始地址:'100',地址数量:'150',租期:'12h'}],
 ['ipv6','IPv6','地址获取与前缀分配','form',{状态:yes,协议:['DHCPv6','静态地址','自动配置'],前缀长度:['自动','56','60','64']}],
 ['route','静态路由','目标网段、网关和接口','rules',{目标网段:'192.168.20.0/24',网关:'192.168.88.2',接口:['LAN','WAN']}]
])
group(2,'无线网络',11,1,[
 ['radio','无线射频','频段、信道与带宽 · 示例无线设备','form',{无线网络:yes,频段:['5 GHz','2.4 GHz'],信道:['自动','36','40','44','48'],带宽:['80 MHz','40 MHz','20 MHz']}],
 ['wifi','无线接口','无线名称与接口配置','edit',['无线名称']],
 ['guest','访客网络','访客接入与隔离','guest'],
 ['roam','接入控制','按设备管理无线接入权限','rules',{设备:client,策略:['拒绝接入','允许接入']}]
])
group(2,'防火墙与转发',4,2,[
 ['firewall','防火墙设置','入站、出站与转发策略','form',{入站:['拒绝','丢弃','接受'],出站:['接受','拒绝'],转发:['拒绝','接受']}],
 ['ports','端口转发','外部端口与内网服务映射','rules',{名称:'NAS',协议:['TCP','UDP','TCP + UDP'],外部端口:'8443',设备:client,内部端口:'443'}],
 ['acl','通信规则','按区域、协议与端口控制流量','rules',{来源:['LAN','WAN'],目标:['WAN','LAN','本机'],协议:['TCP','UDP','ICMP'],端口:'443',动作:['接受','拒绝','丢弃']}],
 ['fastnat','FastNAT 加速','转发加速状态与配置','form',{状态:yes,模式:['软件加速','自动']}]
])
group(2,'网络工具',13,3,[
 ['check','网络检测','检查网关、外网与 DNS 解析','probe'],
 ['ping','Ping','检查目标可达性和延迟','probe'],
 ['trace','Traceroute','查看经过的路由节点','probe'],
 ['lookup','DNS 查询','查看域名解析结果','probe'],
 ['speed','网络测速','测试上下行速度与延迟','speed']
])
group(3,'应用中心',3,0,[
 ['installed','已安装应用','管理服务、版本与卸载','store'],
 ['market','发现应用','浏览可安装的软件包','store'],
 ['feeds','软件源管理','查看软件源与更新索引','feeds']
])
group(3,'应用识别与特征库',10,2,[
 ['feature','在线特征库','检查与更新应用识别规则','feature'],
 ['custom','自定义特征','维护本地应用和分类','rules',{应用名称:'家庭影音',分类:['视频','游戏','办公','其他'],域名:'media.example.org'}],
 ['classes','应用分类','按类别浏览识别范围','classes']
])
group(4,'路由器管理',4,0,[
 ['info','设备信息','固件、资源与运行时间','info'],
 ['hostname','系统配置','主机名与时区','edit',['主机名','时区']],
 ['time','时间同步','NTP 服务与时间服务器','form',{启用同步:yes,时间服务器:'pool.ntp.org'}],
 ['admin','管理访问','HTTPS、SSH 和会话超时','form',{HTTPS:yes,'SSH 端口':'51922',超时:['15 分钟','30 分钟','1 小时']}],
 ['services','启动项','查看服务状态与开机自启','services'],
 ['tasks','计划任务','按指定时间执行维护任务','rules',{任务:['重启路由器','更新软件源','备份配置'],日期:week,时间:'03:00'}]
])
group(4,'文件与维护',7,1,[
 ['harbor','文件管理','Harbor File · 浏览目录与预览文件','files'],
 ['disk','存储与挂载','查看分区使用情况','disk'],
 ['logs','系统日志','系统、内核与服务事件','logs'],
 ['backup','备份与恢复','保存和恢复当前演示配置','backup'],
 ['firmware','固件升级','检查 FanchmWrt 固件版本','firmware'],
 ['restart','重启路由器','模拟重新启动','restart'],
 ['reset','重置演示','清除本次演示的所有更改','reset']
])
group(4,'MyWrt',0,2,[
 ['update','MyWrt 在线升级','更新日志、下载源与安装进度','update'],
 ['all','全部功能','搜索五个页面的功能入口','all']
])
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
function shortcut(id){
 const t=toolsById[id]
 return action(t.g.icon,t.name,t.hint,"launch('"+id+"')",t.g.tone)
}
function modules(tab){
 return '<div class=modules>'+groups.filter(g=>g.tab===tab).map(g=>'<article style="--tone:'+g.tone+'"><h2>'+g.title+'</h2>'+g.items.map(t=>shortcut(t.id)).join('')+'</article>').join('')+'</div>'
}
function quick(ids){
 return '<div class=launch>'+ids.map(id=>{let t=toolsById[id];return '<button onclick="launch(\''+id+'\')"><span class=icon style="--a:'+t.g.tone+';--t:'+t.g.tone+'12">'+ic(t.g.icon)+'</span>'+({appfilter:'应用过滤',black:'黑名单',bind:'固定 IP',exam:'答题上网',market:'应用中心',check:'网络检测',harbor:'文件管理',update:'在线升级',ports:'端口转发',installed:'已安装',feature:'特征库',feeds:'软件源',backup:'备份恢复',logs:'系统日志',traffic:'流量统计',peruser:'用户会话',history:'上下线',mac:'时段管控',speed:'网络测速',wan:'外网设置',wifi:'无线设置'}[id]||t.name)+'</button>'}).join('')+'</div>'
}
const finder='<button class=finder onclick="launch(\'all\')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg><strong>全部功能</strong><small>搜索设置、应用与工具</small>'+ic(6)+'</button>'
function catalog(term=''){
 const hit=Object.values(toolsById).filter(t=>t.id!=='all'&&[t.name,t.hint,t.g.title,t.id,names[t.g.tab]].join(' ').toLowerCase().includes(term.trim().toLowerCase()))
 return hit.map(t=>action(t.g.icon,t.name,names[t.g.tab]+' / '+t.g.title,"launch('"+t.id+"',true)",t.g.tone)).join('')||'<p>没有匹配的功能</p>'
}
let current='',fromSearch=false,searchText='',saved=null
const field=(k,v,val)=>'<label>'+k+(Array.isArray(v)?'<select>'+v.map(x=>'<option '+(x===val?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select>':'<input required maxlength="80" '+(/^开始|^结束|^时间$/.test(k)?'type=time':/端口|分钟|题数|地址数量|起始地址/.test(k)?'type=number min=1 max=65535':'')+' value="'+esc(val??v)+'">')+'</label>'
function show(content){
 const t=toolsById[current]
 openBox(t.name,(fromSearch?'<button class=back onclick="launch(\'all\')">‹ 返回搜索结果</button>':'')+'<p class=context>'+t.g.title+'　·　模拟数据，仅本次演示有效</p>'+content)
 box.scrollTop=0
}
function item(title,desc,extra=''){
 return '<div class="entry row between"><div>'+esc(title)+'<div class=sub>'+esc(desc)+'</div></div>'+extra+'</div>'
}
function smallBtn(label,call){return '<button class=link onclick="'+call+'">'+label+'</button>'}
function launch(id,via=false){
 current=id;fromSearch=via
 const t=toolsById[id],k=t.mode
 if(k==='all'){
  show('<input type=search aria-label="搜索功能" placeholder="搜索功能，如 白名单、WAN、会话" value="'+esc(searchText)+'" oninput="searchText=this.value;box.querySelector(\'.results\').innerHTML=catalog(this.value)"><div class=results>'+catalog(searchText)+'</div>');return
 }
 if(k==='form')return editor()
 if(k==='rules')return ruleList()
 if(k==='black')return blackList()
 if(k==='log')return logView()
 if(k==='report')return report()
 if(k==='store')return storeView()
 if(k==='edit')return edit(t.name,...t.data)
 if(k==='speed')return test()
 if(k==='guest')return guest()
 if(k==='restart')return restart()
 if(k==='probe')return probe()
 if(k==='files')return files()
 if(k==='backup')return backups()
 if(k==='update')return updateView()
 if(k==='reset')return show('<p>清除当前页面的模拟配置、规则和演示备份？</p>'+btn('确认重置','location.reload()'))
 if(k==='info')return show(details({'设备型号':'Radxa E20C','系统':'FanchmWrt','OpenWrt':'25.12.6','平台':'rockchip / armv8','架构':'aarch64_generic','内存':'471 MB / 1 GB','运行时间':reboot?'刚刚启动':'12 天 6 小时 32 分钟'}))
 if(k==='classes')return show(['在线视频 · YouTube、Netflix','聊天 · 微信、Telegram','办公 · Teams、Zoom','游戏 · Steam、Xbox'].map(s=>item(...s.split(' · '))).join('')+btn('管理自定义特征',"launch('custom')"))
 if(k==='services')return show(['dnsmasq','firewall','uhttpd','dropbear','sysntpd'].map(s=>item(s,'开机自启',sw(s))).join(''))
 if(k==='disk')return show(meter('系统分区 /','832 MB / 2 GB',41)+meter('临时目录 /tmp','64 MB / 512 MB',12.5)+btn('浏览文件',"launch('harbor')"))
 if(k==='logs')return show('<pre>12:31:20  dnsmasq   DHCP 租约已分配\n12:30:07  netifd    WAN 已连接\n12:30:05  kernel    eth1 链路已建立\n12:29:51  sysntpd   时间同步完成</pre>'+btn('查看上下线记录',"launch('history')"))
 if(k==='firmware')return show(details({'设备':'Radxa E20C','当前固件':'FanchmWrt 25.12.6','平台':'rockchip / armv8'})+btn('检查固件更新',"runJob(['读取设备型号','比对固件版本','暂无更新'])"))
 if(k==='feeds')return show(details({'包管理器':'apk','系统软件源':'OpenWrt','扩展源':'FanchmWrt','索引':values.feeds?'刚刚更新':'昨日 08:00'})+btn('更新软件源',"runJob(['获取软件包索引','验证索引','软件源已更新'])"))
 if(k==='feature')return show(details({'当前特征库':values.feature?'2026.12.16':'2026.12.01','可用版本':'2026.12.16'})+btn('更新特征库',"runJob(['下载特征库','校验规则','特征库已更新'])")+btn('自定义特征',"launch('custom')"))
}
function defaults(id){
 const data=toolsById[id].data
 return Object.fromEntries(Object.entries(data).map(([k,v])=>[k,Array.isArray(v)?v[0]:v]))
}
function editor(index=-1,device=-1){
 const id=current,t=toolsById[id],rule=t.mode==='rules'
 const state={...defaults(id),...(rule?collections[id]?.[index]:values[id])}
 if(device>=0)state.设备=devices[device]
 show((rule?smallBtn('‹ 返回规则列表','ruleList()'):'')+'<form>'+Object.entries(t.data).map(([k,v])=>field(k,v,state[k])).join('')+'<div role=alert></div><button class=primary>保存并应用</button></form>')
 box.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const data=Object.fromEntries(Object.keys(t.data).map((k,i)=>[k,e.target.elements[i].value.trim()]))
  const warn=s=>e.target.querySelector('[role=alert]').textContent=s
  if(Object.values(data).includes(''))return warn('请填写完整')
  if(data.开始&&data.开始===data.结束)return warn('开始和结束时间不能相同')
  if(id==='bind'&&(!/^(\d{1,3}\.){3}\d{1,3}$/.test(data['IPv4 地址'])||data['IPv4 地址'].split('.').some(n=>+n>255)))return warn('请填写有效的 IPv4 地址')
  if(rule){
   let list=collections[id]??=[]
   if(list.some((r,i)=>i!==index&&(JSON.stringify(r)===JSON.stringify(data)||(id==='bind'&&(r.设备===data.设备||r['IPv4 地址']===data['IPv4 地址'])))))return warn('该规则或地址已存在')
   list[index<0?list.length:index]=data
   render();ruleList()
  }else{values[id]=data;box.close();render();msg('演示配置已保存')}
 }
}
function ruleList(){
 const list=collections[current]??=[]
 show((list.map((r,i)=>item(Object.values(r)[0],Object.values(r).slice(1).join(' · '),smallBtn('编辑','editor('+i+')')+smallBtn('删除','removeRule('+i+')'))).join('')||'<p>暂无规则，可添加第一条。</p>')+btn(current==='quiz'?'新增题目':'新增规则','editor()'))
}
function removeRule(i){collections[current].splice(i,1);render();ruleList()}
function blackList(){
 show(devices.map((d,i)=>item(d,blocked.has(i)?'已暂停上网':'允许上网',smallBtn(blocked.has(i)?'恢复上网':'暂停上网','changeBlock('+i+')'))).join(''))
}
function changeBlock(i){blocked.has(i)?blocked.delete(i):blocked.add(i);render();blackList()}
function address(i){return collections.bind?.find(r=>r.设备===devices[i])?.['IPv4 地址']||config.局域网地址.split('.').slice(0,3).join('.')+'.'+(101+i)}
function deviceRule(id,i){current=id;fromSearch=false;editor(-1,i);if(id==='bind')box.querySelector('input').value=address(i)}
function tabs(labels,active,fn){return '<div class=tabs>'+labels.map((s,i)=>'<button class="'+(i===active?'on':'')+'" onclick="'+fn+'('+i+')">'+s+'</button>').join('')+'</div>'}
function meter(s,v,w){return '<div class=entry><div class="row between">'+esc(s)+'<b>'+v+'</b></div><div class=bar><i style="width:'+w+'%"></i></div></div>'}
function report(p=0){
 const t=toolsById[current],session=['sessions','peruser'].includes(current)
 const base=({traffic:[126.4,24.8],ranking:[55,36,20,17,12,5],category:[68,34,22,14,13.2],sessions:[734,216,50],peruser:[370,251,168,92,69,50]})[current]
 const numbers=base.map((n,i)=>n*(p?session?1+p*.2+i*.05:(p===1?6:26)+i*.1:1))
 show(tabs(session?['当前','昨日峰值','7 天峰值']:['今日','7 天','30 天'],p,'report')+t.data.map((s,i)=>meter(s,session?Math.round(numbers[i])+' 条':numbers[i].toFixed(1)+' GB',numbers[i]/Math.max(...numbers)*100)+(current==='peruser'?smallBtn('查看终端','dev('+i+')'):'')).join(''))
}
function logView(p=0){
 const data={history:['接入无线网络','主动离线','租约续期'],visits:['在线视频 · 26 分钟','网页浏览 · 8 分钟','即时通信 · 12 分钟'],scores:['基础算术 · 5/5 · 放行 30 分钟','英文词汇 · 3/5 · 未通过','基础算术 · 4/5 · 未通过'],wrong:['8 + 7　填写 14，正确答案 15','apple　填写 橙子，正确答案 苹果','9 − 3　填写 5，正确答案 6']}[current]
 show(tabs([current==='visits'?'实时':'今天','历史记录'],p,'logView')+data.map((s,i)=>item(devices[(i+p*3+1)%12],(p?'昨日 ':'')+(15-i-p)+':2'+i+'　'+s,smallBtn('详情','dev('+((i+p*3+1)%12)+')'))).join(''))
}
const packages=[...apps,'Nikki','Tailscale','OpenAppFilter','网络共享','磁盘管理'],installed=new Set(apps)
function storeView(){
 const local=current==='installed'
 show(tabs(['已安装','可安装'],local?0:1,'switchStore')+(packages.map((s,i)=>installed.has(s)===local?item(s,local?(flags[s]?'运行中':'未启用'):'可安装 · 演示包',smallBtn(local?'管理':'安装','packageView('+i+')')):'').join('')||'<p>暂无应用</p>'))
}
function switchStore(i){launch(i?'market':'installed')}
function packageView(i){
 const s=packages[i],has=installed.has(s)
 show(smallBtn('‹ 返回应用列表','storeView()')+item(s,has?'已安装':'待安装',has?sw(s):'')+details({'版本':'1.'+i+'.0 · 示例','空间占用':(i+2)+' MB'})+btn(has?'卸载演示应用':'确认安装','installDemo('+i+')'))
}
function installDemo(i){
 const s=packages[i]
 if(installed.has(s)){installed.delete(s);flags[s]=false}else installed.add(s)
 render();storeView()
}
function probe(){
 show('<form><label>检测目标<input required value="example.org" maxlength=90></label><button class=primary>开始检测</button></form><pre hidden></pre>')
 box.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const out=box.querySelector('pre');out.hidden=false
  out.textContent=e.target.elements[0].value+' · 模拟结果\n'+({ping:'4 次发送，4 次接收，丢包 0%\n平均延迟 18 ms',trace:'1　'+config.局域网地址+'　1 ms\n2　192.0.2.1　8 ms\n3　203.0.113.10　18 ms',lookup:'A　203.0.113.10\nTTL　300 秒',check:'网关可达　1 ms\nDNS 解析正常　12 ms\n外网可达　18 ms'})[current]
 }
}
function files(dir=''){
 const fs={'':['etc','tmp','mnt'],etc:['config'],config:['network','system'],tmp:['system.log'],mnt:['backup.txt']}
 show('<p>/'+(dir==='config'?'etc/':'')+dir+'</p>'+(dir?smallBtn('‹ 上级目录',"files('"+(dir==='config'?'etc':'')+"')"):'')+(fs[dir]||[]).map(x=>action(fs[x]?7:10,x,fs[x]?'目录':'文本预览',"files('"+x+"')")).join('')+(!fs[dir]?'<pre>'+esc(({network:'LAN  '+config.局域网地址+'\nWAN  '+config.协议,system:'hostname  '+config.主机名,'system.log':'netifd: WAN link up','backup.txt':'MyWrt · 本地演示备份'})[dir])+'</pre>':''))
}
function backups(){
 show('<p>将设置、规则、应用和黑名单保存在当前页面内，刷新后清除。</p>'+btn('创建配置备份','backupNow()')+(saved?btn('恢复上次备份','restoreNow()'):''))
}
function backupNow(){saved=structuredClone({config,values,collections,flags,blocked,installed});backups()}
function restoreNow(){
 for(const [obj,src] of [[config,saved.config],[values,saved.values],[collections,saved.collections],[flags,saved.flags]]){
  Object.keys(obj).forEach(k=>delete obj[k]);Object.assign(obj,structuredClone(src))
 }
 for(const [set,src] of [[blocked,saved.blocked],[installed,saved.installed]]){set.clear();src.forEach(v=>set.add(v))}
 box.close();render();msg('演示备份已恢复')
}
function updateView(){
 show(details({'当前版本':values.update?'0.2.0':'0.1.0','最新版本':'0.2.0'})+'<p>示例更新日志 · 增加功能搜索、家长控制和会话统计。仅更新 MyWrt 界面。</p>'+(!values.update?field('下载源',['国内镜像优先，失败回退直连','直连'])+btn('模拟一键升级','upgradeDemo()'):'<p>已是最新版本</p>')+'<details><summary>SSH 手动升级</summary><p>演示版没有可安装的路由器软件包。正式版需核对包源、架构和签名后安装。</p></details>')
}
function upgradeDemo(){runJob([box.querySelector('select').value,'下载更新包','签名校验通过','安装完成','界面资源已更新'])}
function runJob(lines){
 const key=current
 show('<progress value="0" max="'+lines.length+'"></progress><pre></pre>')
 const p=box.querySelector('progress'),log=box.querySelector('pre')
 const timer=setInterval(()=>{
  if(!p.isConnected||!box.open){clearInterval(timer);return}
  log.textContent+=lines[p.value]+'\n';p.value++
  if(p.value===lines.length){clearInterval(timer);values[key]=true;log.after(Object.assign(document.createElement('button'),{textContent:'完成',className:'primary',onclick:()=>box.close()}))}
 },400)
}
function appTiles(){
 return '<article><div class="row between"><h2>我的应用</h2><button class=link onclick="launch(\'market\')">添加应用</button></div>'+([...installed].map(s=>'<div class="row between line"><button onclick="current=\'installed\';fromSearch=false;packageView('+packages.indexOf(s)+')"><span class=icon>'+ic([4,2,2,13,9][packages.indexOf(s)]??3)+'</span>'+s+'</button>'+sw(s)+'</div>').join('')||'<p class=sub>还没有安装应用</p>')+'</article>'
}
function systemSummary(){return '<article><div class="row between"><h2>'+config.主机名+'</h2>'+smallBtn('设备信息',"launch('info')")+'</div>'+details({'固件':'FanchmWrt · OpenWrt 25.12.6','运行时间':reboot?'刚刚启动':'12 天 6 小时 32 分钟','存储空间':'832 MB / 2 GB'})+'</article>'}
