# MyWrt 技术架构

## 1. 用户确认的架构合同（test.6 起的强制目标）

MyWrt 是标准 LuCI 主题本身，不是在 OpenWrt 上额外部署的管理应用。test.5 虽已注册主题、实机独立 PWA 已能显示数据，但其 Bootstrap 兼容模板和 /mywrt/ 跳转入口未通过架构验收，不得延续。

```text
手机 / 平板 / 电脑 / 已安装 PWA
                │
                ▼
原路由器 IP 或管理域名首页 /
                │
                ▼
OpenWrt 原生主题选择（luci.main.mediaurlbase）
                │
        MyWrt 被选中
                ▼
同一 MyWrt App Shell（Vue / TS / Vite / Pinia）
  ├── 统一登录、五个一级页面、响应式布局
  ├── PWA manifest 启动地址 /，根 scope 下严格请求白名单
  ├── MyWrt 原生 LuCI 主题模板承载尚未迁移的功能与插件
  └── 同一 origin 的 /ubus，原生 rpcd ACL / UCI
                │
                ▼
OpenWrt / ImmortalWrt / FanchmWrt
```

## 2. 实施约束

- 标准注册、用户主动选择和卸载恢复，其他主题未选 MyWrt 时不受影响。
- 根路径直接返回 App Shell，不再从 LuCI 跳往 /mywrt/。静态资源放在 /luci-static/mywrt/（资源路径不是管理入口）。
- 不覆盖原厂 /www/index.html、/www/cgi-bin/luci 或其他主题文件；不引入额外守护进程。根入口可使用 uHTTPd 已支持的 index_page 机制，前提是验证现有配置、默认入口回退、HTTP/HTTPS 和安装/升级/卸载恢复。禁止未验证即修改用户设备。若有非标准首页配置，先检测并停止而不是强制覆盖。
- 原生兼容页面需要 MyWrt 自有 header/footer/sysauth 及主题样式，保留原生 LuCI 的实际业务逻辑、认证、菜单和配置提交。禁止 include Bootstrap 作为最终方案。
- PWA 的 id/start_url/scope 与根路径一致；只预缓存无凭据的静态 Shell 和白名单资产，禁止缓存 LuCI、RPC 或认证响应。根导航需保证切回其他主题后不会被 MyWrt 缓存劫持。离线启动策略需经过切换和断网用例验证。
- 不改原型、网络、DNS、防火墙、SSH、密码、HTTPS 证书、绑定域名；保留 test.5 的镜像回退、安装器内置摘要及在线升级机制。

## 3. test.6 实施

- 包内 CGI 索引 `/www/cgi-bin/mywrt-root` 仅响应 GET/HEAD 的根路径，读取当前标准 LuCI 主题。MyWrt 激活时直接输出静态 Shell（HTTP 200，X-MyWrt-Shell: 1）；其他主题则返回原厂 index.html。没有 /mywrt/ 应用目录。
- 安装在验证 stock 首页与 web 配置后，仅调整 uhttpd.main.index_page，记录旧值并 reload；卸载或回退至旧版时恢复该值。已有未知自定义索引、非标准根目录或未提交配置时拒绝接入。不改变 HTTP/TLS 监听或认证设置。
- 兼容功能使用 MyWrt 自有 header/footer/sysauth、兼容 CSS 和 ACL 过滤后的 LuCI 菜单，继续由原生 LuCI 处理表单、权限及认证。PWA 与 native LuCI 保持各自原生认证会话，不复制 Cookie/绕过认证插件；打开原生兼容功能可能需要再次验证。尚未迁移的插件功能仍由原插件执行，而不是伪造实现。
- root-scope worker 在线首先验证根主题标记，然后复用本地静态 Shell；断网使用已缓存的无凭据 Shell。这样避免切换 MaoFan 后被旧缓存劫持。根导航需要一次轻量网络检查；业务数据不阻塞静态资源渲染。
- test.5 的旧更新器不认识新的文件路径白名单，因此从 test.5 到 test.6 采用先切回原主题、卸载 test.5、再用校验后的 test.6 安装器安装；后续 root 版继续使用内置在线更新。实际发布及真机验收以 CI 与设备测试为准。


## 4. 构建验收

根入口主机集成测试实际编译 OpenWrt 25.12 分支对应版本的 uHTTPd、UCI、libubox，验证真实 CGI HTTP 响应、主题开关、标量/列表索引恢复、自定义索引拒绝及原厂首页不变。浏览器测试覆盖根路径 PWA manifest、静态白名单、断网启动及切换其他主题后的 worker 退出。主机测试不是 E20C 的真实 APK 安装或完整 LuCI 插件渲染验收。

## 5. test.6 实机验收

用户报告 Radxa E20C 核心架构验收 11/12 通过，确认标准主题选择、唯一根入口、三端布局、最终品牌、HTTPS PWA 安装、断网静态启动、真实数据和切回 MaoFan 正常。详见 [实机验收记录](acceptance/test.6-e20c.md)。第三方插件兼容性、无代理专项联网验证、在线升级及回退不视为已通过。

## 6. 专用配置写入边界

首个 MyWrt 写入功能仅限保留已确认有效 DHCP 租约，使用登录会话自身的原生 rpcd UCI 接口，不创建通用写入 RPC 或扩大权限。按 MAC 生成独立配置段，查重，拒绝其他暂存变更，校验准确 delta 后临时应用（rollback=true, timeout=90）；只有确认 RPC 成功才显示已确认。失联、关闭页面或未确认不重试写操作，由原生 rpcd 定时器负责恢复。禁止把原生定时器视作断电/重启后仍保证回滚的机制；真实写入链路仍需隔离环境和设备验收。

原生 rpcd 回滚会恢复原始配置及发起会话的 delta 文件。MyWrt 只清理与本次操作完全匹配的残留 delta；不自动重试 apply，不清理其他配置。确认前检查 delta 已清空、目标配置段与预期一致；确认倒计时从发起请求之前计算。超时或结果不明必须等待原生回滚窗口结束并重新读取，不能宣称确定恢复。

配置事务的主机集成测试额外构建固定版本 ubus/rpcd，仅重定位测试编译的文件系统默认路径，使用私有 Unix socket 和测试专用会话 ACL。测试从原生服务读取真实 delta、检查实际 fixture 文件变化及独立回滚定时器，不修改宿主配置；测试通过前不发布该写入功能。

配置事务现由一个共享 UCI transaction 实例串行管理，静态 IP、标准 LAN→WAN MAC 转发规则（含 UTC 每日时段）、DHCP WAN IPv4 DNS、LAN DHCP 租期、系统主机名使用同一临时应用、精确 delta、确认和回滚机制。仅配置层验证；实际 firewall4/dnsmasq/netifd 生效、代理绕行、其他管理会话并发仍需专项验收，不把规则存在视为全面禁网。禁止在真机验收前发布为稳定功能。

P2 数据来源：仅按需查询已安装 vnStat 的小时/日记录和 nlbwmon 当前记账周期数据，固定命令、8 秒/256 KiB 输出限制；不启动服务或自动安装软件，不将缺失时间桶视为零或声称完整历史。Harbor 使用现有原生 file ACL、受限目录和逐级 lstat，只读文本预览；配置目录只列文件名。原生 cgi-backup POST 使用内存 SID、备份读取 ACL、32 MiB 流式上限及 gzip 检查，浏览器下载不缓存；恢复仍走 LuCI 原生确认。所有数据按需读取，断开后清理视图。

P1 网络专用配置增加现有静态 LAN 子网的 DHCP 地址池（保留网关及现有租约、拒绝非标准配置）与标准 WAN→LAN IPv4 单端口 DNAT（TCP/UDP、外部端口≥1024、唯一有效租约目标、冲突拒绝、显式暴露确认）。不自动暴露管理服务，不修改已有转发；服务公网可达性与真实 firewall4 行为需真机验收。LAN 管理 IP/子网修改、非标准 WAN 协议仍走原生确认流程。

本地 PWA 配置事务与软件包变更互斥：发起 UCI 写入前读取实际 updater 状态，非安全空闲时拒绝；本地待确认 UCI 事务阻止 MyWrt 软件包升级/回退及主动 PWA 刷新。其他浏览器、SSH、第三方 LuCI 并发操作不在本地锁保护范围内，待确认期间勿执行其他管理操作。恢复自动 DNS 仅删除标准 DHCP WAN 的 dns/peerdns 配置选项，回到 netifd 默认行为。

局域网 DNS 仅操作单实例 dnsmasq 的命名 domain 记录，检查同名 host/domain/cname，不修改第三方记录、插件 DNS 或通用 dnsmasq 参数；NTP 仅修改现有标准 timeserver 的 server 列表，启动项仅查询实际 init_enabled。使用共享 UCI 事务和原生 ACL，实际 DNS 接管与 NTP 同步效果仍需真机测试。

Nikki 专用写入使用有限 UCI 类型读取与精确单 MAC 规则校验，明确拒绝未知字段、禁用规则和 IP 条件，只有现存 dns/proxy 两项变化可提交。其他规则不重排。共享事务验证读取可限制为 lan_access_control 类型，避免读取完整配置；原生 ACL 不变。

终端当前连接读取现有 LuCI getConntrackList（不新增权限），先检查实际内核计数上限，仅匹配当前在线唯一 IPv4 的原始方向源/目的地址；不根据代理或 NAT 猜测归属，不将 nlbwmon 累计数误作实时会话。

无线配置仅通过原生 wireless ACL 的 wifi-iface 类型读取，界面投影不保存密码。仅对现有启用 LAN/guest AP 写入 ssid/hidden/guest isolate；拒绝非标准结构、状态变化及无效 UTF-8 长度。实际无线重载与客户端恢复需真机专项验证。

时区仅使用 LuCI 原生时区列表中的配对值，提交 zonename/timezone 两字段并核对；启动项读取使用 rc.list，不执行每个服务的运行检查。IPv6 和管理访问页只显示原生数据及显式未知值，不读取密钥、不改变网络及管理入口。

FWX 黑名单与总开关使用明确限定的 mac_blacklist/base/settings 和 fwx 已有命名 section，经 UCI delta 检查和确认回滚；不调用不明 common 写入或伪造插件授权。上游规则管理器周期读取黑名单，白名单有独立重载机制，保持只读及原生管理入口；实际内核规则及代理路径需要设备验证。

Harbor 文件写入使用已有 native ACL，固定 mktemp/mv/mkdir/rm/rmdir 参数，限制 root 所有且其他用户不可写的 /mnt 子目录。临时文件独占创建、内容校验后替换；不直接截断目标，不递归删除。不新增文件 ACL；不保证其他 root 进程并发下的原子条件更新，禁止并发管理。

网络扩展限定现有接口及简单 schema，WAN 静态地址要求网关同子网且不与 LAN 重叠；不改物理设备、PPPoE 凭据，切换 DHCP 保留旧静态字段。IPv6 仅编辑现有前缀选项；静态路由只新增明确网段经 LAN 内网关、拒绝默认路由及 LAN 重叠；卸载仅允许关闭以避免代理/过滤兼容风险。真实 netifd/firewall4 运行效果需设备测试。

系统维护使用原生 ACL，计量服务启停仅限已知名称、执行后必须核对 running；重启只发送原生 system.reboot，不自动重试、不声称设备已经重启。计划任务不显示可能包含秘密的命令，不提供任意 shell 执行。iperf3 使用固定参数、显式授权目标与速率上限、原生 file.exec ACL，不自动安装或请求公共测速站。

Nikki 可追加单 MAC 独立规则及移除 MyWrt 规则，保留既有顺序，不改变订阅、代理配置文件或授权信息。Tailscale 固定 status --json 命令投影有限运行状态，现有 ACL 未授权时不可用，非登录或配网管理。

受限恢复仅操作已明确确认的可信 /etc/config 普通文件归档，依赖原生 CGI/工具 ACL 与共享维护互斥、独立 SHA256/清单核对，不新增权限或自动重启。暂存路径存在则拒绝覆盖；异常可能遗留归档或部分恢复，需管理员核对，跨会话并发不保证原子性。完整备份恢复继续原生流程。

候选构建独立于发行：同一 SDK 和校验器构建 test.8 APK、校验旧 updater 接受新包，仅 Actions artifact，不发布目录或 GitHub release。测试不等同物理设备升级、无代理可达性和真实网络规则执行。

FWX 原生编辑固定 API 白名单，限制 MAC、应用 ID、星期、同日时段和名称（禁止 shell 元字符，因上游 agent 转发实现）；原生权限不新增，不自动重试，直接提交无 UCI 自动回滚。仅投影和核对真实响应；记录白名单使用原生分页接口，拒绝截断数据。

无线密码仅在内存事务中传递，不缓存、不回显旧密码。仅在既有 guest 网络/独立区域/DHCP 符合条件时创建 AP，不自动建立新的网络或放行规则。射频只支持标准 mac80211 开关和自动信道，真实硬件需专项验证。

PPPoE 仅支持标准 WAN、已安装 ppp-mod-pppoe，不回显或缓存拨号凭据；LAN 管理地址只允许原子网内修改，需稳定管理入口且拒绝与已知地址及 DHCP 地址池冲突。跨子网迁移保留原生流程；主机记录不能证明所有静态设备地址空闲。

计划任务仅管理标记且严格匹配的计量服务固定命令；原生 file ACL 及 cron reload，读后验证，不执行用户任意命令。通信规则仅追加独立拒绝规则、删除 MyWrt 标识且未变化的规则；不改区域默认策略或放行公网访问。

Tailscale 配置保存走 UCI 确认回滚，独立服务重启走原生 rc.init 并核对 rc.list running，不自动重启或推断节点可达性。保留原 state 文件及认证数据。

固件与恢复出厂专用操作使用固定原生接口、共享互斥、独立摘要/兼容性验证和明确确认，不支持强制刷写或未检测支持的擦除；暂存文件已存在时拒绝覆盖，取消后需原生核对。CI 不执行任何真实刷写或恢复出厂。

FWX 记录读取使用固定原生 API，限制分页和投影字段；只展示分类时长、真实记录和本地特征库信息，不伪造零值图表、授权或应用名。自定义特征规则及远端更新仍使用原生界面。

可选计量工具安装与软件源索引更新复用 LuCI package-manager-call 的固定 CGI exec 请求及现有 ACL，响应和超时受限，安装后读取实际包状态；不创建通用命令接口或自动配置新软件源。源只投影协议和主机，不显示认证字段。

FWX 工作模式只改变其原生工作参数，不自动修改 LAN/WAN/DHCP。无线 MAC 拒绝列表只操作现有标准 AP 并核对精确 delta，不覆盖允许列表；依赖无线硬件和原生 ACL。
