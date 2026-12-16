# 安装、实机验收与安全卸载 (`docs/INSTALL.md`)

## 1. 安装与主题切换（test.5 历史方案）

**test.5 未通过统一入口架构验收。** 当前 `/mywrt/` 地址和 Bootstrap 兼容模板仅描述已发布历史版本；test.6 不得沿用，暂不提供新安装命令，直至根入口、PWA 和主题模板验收完成。

自 test.5 起，使用 GitHub Releases 的自包含安装器，不使用早期 test.1–test.3 签名测试包作为在线升级起点。

- `mywrt-core` 安装 rpcd 扩展、ACL、更新器与 SSH CLI；`luci-theme-mywrt` 安装 `/www/mywrt/*`。
- 以标准 LuCI 主题注册 MyWrt，不自动改变当前主题；不修改网络、防火墙、SSH、TLS、DNS 或密码，不重启路由器。
- 安装器由固定 Release 提供，执行前必须核实其 SHA256；安装器内置该版本两个 APK 的大小和 SHA256，无需访问 GitHub API。发行说明中的命令自动在国内加速镜像与官方源间切换。
- 对已通过完整性和路径审计的本地 APK，事务级使用 `apk add --no-network --allow-untrusted`，不修改全局信任策略，不跳过依赖检查。先预演，安装后检查实际版本、文件及 RPC，失败尝试回退。
- 目前只验证 OpenWrt 25.12 APK 构建，真实 E20C 安装尚待验收。

## 2. SSH 一键安装（无需 Node.js / SDK / Docker）

使用已发布的 test.5 或后续兼容预发行版。在官方 Releases 页面打开对应版本，复制其发行说明中的完整安装命令（含固定版本号及 SHA256）；不要执行未经核实的远端脚本。

连接 Radxa E20C：

```bash
ssh -p 51922 root@192.168.88.1
```

在路由器 SSH 内执行发行说明中的命令。安装器在不满足固件、依赖或完整性要求时停止；不强制覆盖旧版未跟踪安装。若已有早期测试包，先检查现状，不直接混用旧安装器。安装成功后通过 `mywrt status` 检查状态。进入 LuCI 系统 → 系统 → 语言和界面，选择 MyWrt，保存应用；原管理首页进入 PWA。MyWrt 账号与会话中提供系统主题设置和显式兼容管理入口。test.4 是未注册主题的历史预发行版，新验收从 test.5 开始。

## 3. 分场景实机验收指引

### 场景 A：普通局域网 HTTP 网页验收
- 访问：`http://192.168.88.1/mywrt/`（同时确认 `http://192.168.88.1/cgi-bin/luci` 原生 LuCI 正常）。
- 验证项：
  1. 未登录时强制显示登录页，输入错误密码被拦截；
  2. 正确 `root` 密码登录成功，退出登录后回到登录页；
  3. 概览、设备、网络、应用、系统五个一级页面数据真实读取（主机名、固件、内存、存储、WAN/LAN/DNS、设备在线与仅租约区分、已发现插件）；
  4. 暂未接入功能明确显示“暂未接入”而非模拟成功。
- *说明*：普通 HTTP 下浏览器不会注册 Service Worker，属于正常浏览器安全限制。

### 场景 B：可信 HTTPS 环境 PWA 验收
- 前提：使用路由器**已有**的可信 HTTPS 证书与正确域名访问 `https://<您的可信域名>/mywrt/`（请勿为了测试修改证书、DNS、防火墙或向公网暴露管理口）。
- 验证项：
  1. 浏览器 DevTools -> Application -> Manifest：名称为 `MyWrt`、`display: standalone`、图标加载正常；
  2. Application -> Service Workers：已激活且作用域严格为 `/mywrt/`（不干扰 `/cgi-bin/luci`）；
  3. Application -> Cache Storage：仅存在 `mywrt-static-*` 静态资源，**绝无 `/ubus` 或认证凭据**；
  4. 模拟断网后刷新 `/mywrt/`：App Shell 仍可打开并切换页面，顶部显示明确离线提示。

### 场景 C：真实手机安装与手势验收
- **iOS Safari**：使用可信 HTTPS 打开 `https://<您的可信域名>/mywrt/` -> 点击“分享” -> “添加到主屏幕” -> 从桌面图标独立窗口启动，测试跟手左右滑动、首尾循环与底部药丸指示器。
- **Android Chrome**：使用可信 HTTPS 打开 -> 浏览器弹出或菜单点击“安装应用” -> 独立窗口启动，验证离线打开 App Shell 与恢复联网后自动重新拉取真实数据。

## 4. 查看日志与安全卸载
```bash
# 查看路由器端日志
ssh -p 51922 root@192.168.88.1 'ubus list mywrt; logread -e rpcd | tail -n 30'

# test.4 起使用内置 CLI 卸载（保留原生 LuCI 与网络配置）
ssh -p 51922 root@192.168.88.1 'mywrt uninstall'
```
