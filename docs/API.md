# MyWrt 接口与数据模型 (`docs/API.md`)

## 1. 传输协议
- 端点：同源 `POST /ubus`（由 OpenWrt `uhttpd-mod-ubus` 提供）。
- 协议：JSON-RPC 2.0 `{"jsonrpc":"2.0","id":N,"method":"call","params":[sid, object, method, args]}`。
- 凭据传递：`credentials: 'omit'`，`sid` 仅位于 JSON 请求体中，不依赖 Cookie，天然防护 CSRF。

## 2. 认证接口（已实现）
- 登录：`session.login({ username, password, timeout })`（使用匿名 SID `00000000000000000000000000000000`）。
- 权限探测与会话保活校验：`session.access({ scope, object, function })`。
- 退出：`session.destroy({})`。

## 3. OpenWrt 原生只读接口映射（alpha.1 已实现）

| MyWrt 业务模块 | 调用的 ubus 对象与方法 | 说明 |
|---|---|---|
| `capabilities` | `system.board`, `mywrt.capabilities`, `luci-rpc.getWirelessDevices`, `mywrt.packages`, `session.access` | 运行时固件、包管理器、无线硬件、权限检测 |
| `system` | `system.board`, `system.info`, `mywrt.status`, `luci.getMountPoints` | CPU jiffies 增量（非 Load Average）、内存、挂载点、温度、运行时间 |
| `network` | `network.interface.dump`, `network.device.status`, `luci-rpc.getWirelessDevices`, `luci-rpc.getDHCPLeases` | WAN/LAN/DNS/DHCP/Wi-Fi 状态与 WAN 字节计数器增量网速 |
| `devices` | `mywrt.clients`, `luci-rpc.getDHCPLeases`, `luci-rpc.getHostHints` | 邻居表 + DHCP 租约 + HostHints 按 MAC 去重，区分 `online` 与 `lease-only` |
| `applications` / `packages` | `mywrt.packages`, `luci.getInitList` | 已安装软件包只读查询与插件注册表自动发现 |
| `updates` | 前端本地状态机（`unconfigured`） | alpha.1 仅返回当前构建版本与未启用状态，待签名体系建立后接入远端清单 |

## 4. `mywrt-core` ucode 扩展方法（`/usr/share/rpcd/ucode/mywrt`）
- `mywrt.capabilities`：发行版、版本、架构、包管理器（`apk`/`opkg`）、LuCI 菜单类型。
- `mywrt.status`：`/proc/stat` CPU 总/空闲 jiffies、热区温度、挂载点容量。
- `mywrt.clients`：`/sbin/ip -4 neigh show` 邻居表解析（无用户输入参数）。
- `mywrt.packages`：`apk list --installed` / `opkg list-installed` 只读列表。
- `mywrt.version`：`mywrt-core` 自身版本。

## 5. 错误与重试策略
- 只读请求（`callRead`）在遇到 `network` / `timeout` 错误时最多重试 1 次。
- 写请求（`callWrite`）**永不自动重试**。
- uHTTPd 返回 `-32002 Access denied` 时，客户端自动探测 `session.access` 以精确区分“会话过期（跳转登录）”与“真实 ACL 权限不足”。
