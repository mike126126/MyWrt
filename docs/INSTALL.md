# 安装、验收与安全卸载 (`docs/INSTALL.md`)

## 1. 安全并存原则
`v0.1.0-alpha.1` 采用与现有 LuCI 完全并存的安装策略：
- `mywrt-core` 仅安装 `/usr/share/rpcd/ucode/mywrt` 与 `/usr/share/rpcd/acl.d/mywrt-core.json`。
- `luci-theme-mywrt` 仅安装 `/www/mywrt/*`。
- **不覆盖** `/www/index.html` 或原生 LuCI 文件，**不切换**默认主题，**不修改**网络、WAN/LAN、防火墙、SSH 或密码，**不自动重启**路由器。

## 2. 安装前只读诊断（建议）
```sh
sh collect-router-info.sh /tmp/mywrt-diag.txt
cat /tmp/mywrt-diag.txt
```

## 3. 安全测试安装（Radxa E20C / OpenWrt 25.12.6 APK）
将 `mywrt-core-0.1.0_alpha1-r1.apk`、`luci-theme-mywrt-0.1.0_alpha1-r1.apk`、`SHA256SUMS` 和 `scripts/install/install-test.sh` 上传至路由器 `/tmp/mywrt-test/` 后执行：

```sh
cd /tmp/mywrt-test
sh install-test.sh .
```

或手动执行校验与安装：
```sh
sha256sum -c SHA256SUMS
apk add --allow-untrusted ./mywrt-core-0.1.0_alpha1-r1.apk ./luci-theme-mywrt-0.1.0_alpha1-r1.apk
/etc/init.d/rpcd reload
```
> 说明：`v0.1.0-alpha.1` 测试包尚未配置正式签名密钥，因此需对本地测试包使用 `--allow-untrusted`；切勿全局关闭路由器包签名校验。

## 4. 访问地址
- MyWrt 独立测试入口：`http://<路由器IP>/mywrt/`（或 HTTPS `https://<路由器IP>/mywrt/`，HTTPS 环境下可验证完整 PWA 与安装）
- 原生 LuCI 应急入口：`http://<路由器IP>/cgi-bin/luci`（保持不变）

## 5. 查看日志与安全卸载
```sh
# 查看 rpcd / uhttpd 日志
logread -e rpcd
logread -e uhttpd

# 安全卸载（不触碰原生 LuCI 与任何系统配置）
sh uninstall-test.sh
# 或手动卸载：
apk del luci-theme-mywrt mywrt-core && /etc/init.d/rpcd reload
```
