# 安装、实机验收与安全卸载 (`docs/INSTALL.md`)

## 1. 安全并存原则
`v0.1.0-alpha.1` 采用与现有 LuCI 完全并存的安装策略：
- `mywrt-core` 仅安装 `/usr/share/rpcd/ucode/mywrt` 与 `/usr/share/rpcd/acl.d/mywrt-core.json`。
- `luci-theme-mywrt` 仅安装 `/www/mywrt/*`。
- **绝不覆盖** `/www/index.html` 或原生 LuCI 文件，**不切换**默认主题，**不修改**网络、WAN/LAN、防火墙、SSH、TLS 证书、DNS 或密码，**不重启**路由器。
- 安装包使用 ECDSA 密钥进行 APK v3 签名，安装脚本强制校验 `SHA256SUMS` 与 `mywrt-test-signing.pub.pem`（使用临时 `--keys-dir`，**不使用 `--allow-untrusted`，不修改 `/etc/apk/keys`**），并在安装前执行严格路径白名单审计与 `--simulate --no-network` 预演，防止意外升级无关软件包。

## 2. macOS 一键诊断与安装（无需 Node.js / SDK / Docker）
从 GitHub Pre-release 下载完整测试包 `mywrt-v0.1.0-alpha.1-test-bundle.zip` 并解压后，在终端进入解压目录：

### 第一步：只读脱敏诊断（先查后装）
```bash
bash macos/diagnose-router.sh -h 192.168.88.1 -p 51922 -u root
```
脚本使用 Dropbear 兼容的 SSH 管道传输与执行，输出脱敏诊断报告至本地 `mywrt-router-diagnostics-*.txt`。

### 第二步：安全测试安装
```bash
bash macos/install-mywrt.sh -h 192.168.88.1 -p 51922 -u root
```
脚本将自动：
1. 在 macOS 本地通过 `shasum -a 256 -c SHA256SUMS` 校验所有文件；
2. 连接路由器读取真实机型、固件版本与 `apk` 版本并请用户确认；
3. 通过 Dropbear 兼容的 `tar`-over-SSH 传输并在路由器上执行 `install-test.sh`；
4. 安装后自动验证 `apk info -e`、文件完整性以及 `ubus call mywrt version` / `capabilities`，任一步骤失败则自动回滚。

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

# macOS 一键安全卸载（可重复安全执行，严格校验卸载结果）
bash macos/uninstall-mywrt.sh -h 192.168.88.1 -p 51922 -u root
```
