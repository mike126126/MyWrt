# MyWrt 产品开发路线图 (`docs/ROADMAP.md`)

所有后续开发（无论由何种 AI 编程工具或人类开发者执行）均遵循以下统一路线图与技术架构，不得擅自重构既有架构或破坏原型设计基线。

| 版本 | 开发重点 | 当前状态 |
|---|---|---|
| **v0.1.0-alpha.1** | 正式工程、原型迁移、认证、PWA 基础、只读接口、标准 LuCI 主题注册与切换、唯一根入口 PWA、MyWrt 自有兼容模板、无代理安装/更新、首个 APK 安装包 | **test.6 已发布，E20C 核心架构实机验收 11/12 通过；插件兼容、在线升级与回退仍待专项验收** |
| **v0.1.0-alpha.2** | 概览真实功能完善、历史流量持久化采样、性能及 PWA 优化 | 规划中 |
| **v0.1.0-alpha.3** | 设备管理、固定 IP、上网黑名单、家长控制与安全配置写入 | 规划中 |
| **v0.1.0-alpha.4** | 网络管理（WAN/LAN/DHCP/Wi-Fi/端口转发）、配置提交与超时自动回滚 | 规划中 |
| **v0.1.0-alpha.5** | 应用中心、第三方插件（Nikki / OpenAppFilter / Tailscale / FWX）深度适配 | 规划中 |
| **v0.1.0-alpha.6** | 系统管理、日志/文件浏览、MyWrt 在线升级完整性验证与回退机制 | 规划中 |
| **v0.1.0-beta** | 跨固件（OpenWrt / ImmortalWrt / FanchmWrt）、跨平台兼容与稳定性测试 | 规划中 |
| **v0.1.0** | 首个正式稳定版本 | 规划中 |

### test.7 优先修复（用户实机反馈）

- 离线冷启动保留 App Shell，暂停实时 RPC；重新连接后校验仍有效的内存会话或在 App 内重新验证。不能通过持久化密码或 Token 模拟自动登录。
- 原生 LuCI 已有功能优先提供明确的兼容入口（实际支持及 ACL 由 LuCI 判定），逐步实现原型中的 MyWrt 专用功能；缺少实现或插件的能力继续如实标记，不伪造可用。第三方应用先验证原生兼容，再做深度适配。

- test.7 发布门槛：完整 CI 及实际 SDK APK 构建；通过 test.6 原版 updater 对新 APK 的审计和版本比较。该主机测试不替代真机 APK 事务、无代理网络及回退验收。

### test.8 第一批真实功能

- P0：根导航网络请求最长等待 2.5 秒，路由器不可达时回退已缓存静态 Shell。
- P1：读取实际 LuCI JSON 菜单，仅为已安装并检测到入口的插件提供管理链接；固定 IP 与通信规则使用原生 LuCI 确认流程。未完成专用写入、自动回滚及旧 Lua 菜单验证。
- P2：新增内核 conntrack 总数/容量、接口计数器及现有实时采样、最近 200 条系统日志（最多 64 KiB）。历史持久采样、每终端准确流量排行、安全文件浏览、专用备份恢复仍待开发。不能将接口启动以来累计误称为今日流量。

- test.8 follow-up: recognize split FWX packages, native firewall compatibility for device restrictions, clear throughput history when counters reset. Dedicated device restriction writes remain pending.

### test.8 专用设备配置第一步

静态 IP 分配改为 MyWrt 自有页面，读取原生 DHCP 配置和有效租约；仅允许保留当前租约的 MAC/IPv4、删除 MyWrt 创建的绑定，不覆盖第三方规则。使用现有 rpcd ACL，不新增写权限；核对会话暂存 delta，仅允许预期 DHCP 变更，原生 `uci.apply` 启用 90 秒回滚保护，明确确认或回滚。未确认时不宣称配置永久生效。仍需真实 rpcd/设备验证，尤其是服务重启或断电期间的回滚行为。设备禁网、任意地址编辑及网络配置专用写入待后续开发。

补充：原生回滚可能恢复暂存 delta，必须精确核对并清理本次 delta 后再读取；确认前检查已应用状态及确认窗口。

新增原生写入测试门槛：CI 真实编译 OpenWrt 25.12 对应的 ubus 与 rpcd，在独立临时配置、独立 socket、测试专用 ACL 下验证静态绑定 delta、拒绝未授权写入、定时回滚、暂存清理、显式确认/回滚。不能替代真机 DHCP 服务应用和网络恢复验收。

### test.8 配置模块扩展

新增专用页面：标准 LAN→WAN MAC 转发限制及 UTC 每日时段、DHCP WAN IPv4 DNS、LAN DHCP 租期、系统主机名。复用单一共享 UCI 事务；不扩展 ACL。代理/VPN/提前放行/已有连接可能不受转发规则控制；不宣称全面禁网。WAN 协议、LAN 地址及地址池、任意端口转发、第三方插件写入仍由原生兼容页面负责。
