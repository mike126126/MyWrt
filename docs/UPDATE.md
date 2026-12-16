# 在线更新（GitHub Releases）

参考 MaoFan 的独立后台更新进程、状态/日志查询及镜像回退，不复制其直接解包覆盖系统文件方案。

- 唯一版本发现源为 https://api.github.com/repos/mike126126/MyWrt/releases；明确指定版本时查询 /tags/{tag}。
- 稳定版、beta、开发版分别按 tag 与 prerelease 筛选；草稿与缺少 install.sh 或两个对应 APK 资产的版本不得安装。
- 官方 API 的 asset digest（sha256）和 size 必须存在并校验。加速镜像只供 APK 文件下载，摘要不从镜像获取。镜像失败或校验不匹配回退官方源。
- 不需要自建 ECDSA、usign、GitHub Environment Secrets 或独立渠道索引。信任固定官方 GitHub 仓库和 HTTPS；仓库被控制时攻击者可能同时控制资产和摘要，此方案并非独立数字签名。
- 仅对校验完成、路径审计通过的本地 APK 使用 apk add --no-network --allow-untrusted；不改变全局 APK 信任设置、不跳过依赖检查。
- 首次安装器由构建脚本嵌入相同更新引擎。使用固定 Release 资产及其独立核实 SHA256，下载、校验、执行一条命令。
- 后台任务与网页会话分离、互斥锁、状态文件、日志、备份当前包及 SHA256、失败回退。恢复失败必须显示 recovery-required，保留 SSH 和原生 LuCI。
- PWA 缓存与路由器软件更新独立，不更新 OpenWrt 固件。
- 当前只目标适配 OpenWrt 25.12 APK，真实设备安装和在线更新尚需验证。不要使用早期签名 test.1–test.3 作为这套生命周期的起点。

CLI: mywrt status / check-update / update / rollback / repair / uninstall。

首次安装必须显式指定与发行说明一致的版本；SSH 同步安装、更新及回退使用临时副本执行，避免 APK 替换正在运行的更新器。安装与回退后均检查两个 APK 的实际版本，而不只检查软件包是否存在。
