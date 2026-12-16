# MyWrt 在线更新、版本管理与签名信任体系 (`docs/UPDATE.md`)

## 1. 三类升级解耦
1. **PWA 静态资源同步**：浏览器通过 `./version.json` 与 `swRegistration.update()` 发现新版静态资源，后台下载完整 App Shell，等待安全时机由用户切换，绝不打断表单编辑。
2. **MyWrt 软件包在线更新**：由路由器端 `/usr/libexec/mywrt/mywrt-updater` 事务引擎独立执行（与浏览器和 `rpcd` 生命周期解耦），通过 `mywrt.update` ubus RPC 或 `/usr/bin/mywrt` CLI 驱动。
3. **OpenWrt 系统固件升级**：独立操作系统刷机，不在 MyWrt 在线更新范围内。

## 2. 统一版本模型与渠道
- 支持三个渠道：`stable`、`beta`、`development`。
- 严格采用数值型 SemVer 比较（[version.ts](../frontend/src/utils/version.ts) 与 `mywrt-updater` `semver_cmp`），确保 `alpha.2 < alpha.10`、`test.2 < test.3 < beta.1 < 0.1.0`。
- 单调递增 OpenWrt APK v3 映射（已由 OpenWrt 25.12.6 `apk version -t` 验证）：
  - `0.1.0-alpha.1-test.2` → `0.1.0_alpha1-r2`
  - `0.1.0-alpha.1-test.3` → `0.1.0_alpha1-r3`

## 3. 长期签名信任体系 (`keys/keyring.json`)
- **开发签名身份 (`mywrt-dev-v1`)**：
  - APK v3 ECDSA-P256 公钥：`keys/mywrt-dev-v1.apk.pub.pem`（SHA256 `e0e9ef9113d13a306676b90071fa665143474963062969177a7ad7cb92fa5727`）
  - 清单/索引 Ed25519 `usign` 公钥：`keys/mywrt-dev-v1.usign.pub`（SHA256 `b25af3db9411c8b56d23f701318b47ea8c782bfd8069b29969c082c504848e53`）
  - 私钥仅存放于受保护 GitHub Environment `release-dev` 的 Secrets（`MYWRT_DEV_APK_SIGN_KEY`、`MYWRT_DEV_USIGN_SEC_KEY`），严禁进入 Git、构建产物或日志；缺失时发布工作流直接失败，绝不生成随机临时密钥。
- **生产签名身份 (`mywrt-prod-v1`)**：预留于独立 `release-prod` 环境，与开发密钥完全隔离。
- **密钥吊销与轮换**：`/etc/mywrt/revoked-keys.list` 支持吊销失效 `key_id`；更新过程绝不从未经验证的新包自动导入新公钥。

## 4. 事务状态机与自动回滚
状态机：`idle` → `checking` → `downloading` → `verifying` → `preflight` → `backing-up` → `installing` → `validating` → `completed`；异常状态：`failed`、`cancelled`、`rolling-back`、`rolled-back`、`recovery-required`。
- **互斥锁与进程隔离**：`/var/run/mywrt/lock` 原子互斥锁；异步任务复制到 `/tmp/mywrt-tx-<id>.sh` 后 `nohup` 脱离 `rpcd` 运行，防止升级 `mywrt-core` 或重载 `rpcd` 导致自身中断。
- **真实回滚**：升级前保存当前已验证版本 APK 至 `/etc/mywrt/backup/previous/`；安装或验证失败时恢复旧版 APK 并重新校验文件与 `ubus call mywrt version`，仅验证通过后才报告 `rolled-back`，否则报告 `recovery-required` 并给出 SSH 恢复命令。
