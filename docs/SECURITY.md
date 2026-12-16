# 安全与权限规范 (`docs/SECURITY.md`)

## 1. 认证与会话安全
- 复用 OpenWrt 原生 `rpcd` `session.login` / `session.access` / `session.destroy`。
- Session ID 仅保存在浏览器内存中，**严禁写入** `localStorage`、`sessionStorage`、`IndexedDB`、Cookie 或 Service Worker Cache。
- 登录表单提交后立即清空响应式密码状态；源码中零硬编码账号密码。
- 未认证状态下 `ApiClient` 拒绝发出除 `session.login` / `session.access` 外的任何调用，前端强制展示登录界面。

## 2. 服务端最小权限 ACL
- `backend/acl/mywrt-core.json` 将 `mywrt-core-readonly`（含更新状态、检查与日志）与 `mywrt-update-write`（启动、取消、回退和更新偏好写入）分离，由 rpcd ACL 授权。
- 严禁向 `unauthenticated` 授予任何敏感系统、网络、设备或软件包查询权限。

## 3. XSS、CSRF 与命令注入防护
- **XSS**：ESLint 强制 `vue/no-v-html: error`，所有设备名、SSID、包名、日志均通过 Vue 文本插值自动转义，严禁使用 `innerHTML` 拼接真实路由器数据。
- **CSRF**：`/ubus` 请求使用 `credentials: 'omit'` + `application/json` 请求体传递 `sid`，不受跨站 Cookie 自动携带影响。
- **命令注入与路径穿越**：`backend/ucode/mywrt` 仅接受固定更新操作及经白名单校验的版本、渠道、来源和任务 ID，并进行 Shell 参数转义；不接受任意命令、URL 或文件路径。

## 4. 脱敏与高风险操作保护
- 诊断脚本 `scripts/diagnostics/collect-router-info.sh` 严格只读并自动脱敏，不导出 `/etc/shadow`、完整 UCI 配置、Wi-Fi/VPN/Tailscale 密钥或会话凭据。
- 网络、防火墙、重启、恢复出厂设置与固件刷写等高风险写操作在 v0.1.0-alpha.1 保持关闭，未来版本将配套二次确认与超时回滚机制。

## 5. 软件更新信任边界
- 固定官方 GitHub Releases 与 HTTPS、强制 SHA256 和大小校验，镜像不提供信任元数据。不维护自定义签名密钥；这不是独立代码签名。仅对已校验的本地 APK 使用事务级 `--allow-untrusted`，不改变全局信任。
