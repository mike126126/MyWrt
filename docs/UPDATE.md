# 在线更新（GitHub Releases）

参考 MaoFan 的独立后台更新进程、状态/日志查询及镜像回退，不复制其直接解包覆盖系统文件方案。

- 首次安装器内置指定版本的 APK SHA256 和大小，外部先校验安装器摘要；无需 GitHub API 即可安装。
- 在线更新首先尝试官方 GitHub Releases API（短超时），失败回退同一项目 `release-metadata` 分支的静态 `releases.json`，通过 jsDelivr CDN 两个入口访问。发布流水线自动生成，无需手动维护或配置密钥。
- 稳定版、beta、开发版分别按 tag 与 prerelease 筛选；草稿与缺少 install.sh 或两个对应 APK 资产的版本不得安装。
- 官方 API 或项目静态目录中的 asset digest（sha256）和 size 必须存在并校验。APK 加速镜像只提供文件字节；镜像失败或校验不匹配回退其他源。静态目录 HTTPS CDN 是额外信任方，可能有缓存延迟；不是独立代码签名。
- 不需要自建 ECDSA、usign、GitHub Environment Secrets 或人工维护的渠道索引。信任固定官方 GitHub 仓库、HTTPS 及静态目录 CDN；仓库被控制时攻击者可能同时控制资产和摘要，此方案并非独立数字签名。
- 仅对校验完成、路径审计通过的本地 APK 使用 apk add --no-network --allow-untrusted；不改变全局 APK 信任设置、不跳过依赖检查。
- 首次安装器由构建脚本嵌入相同更新引擎。使用固定 Release 资产及其独立核实 SHA256，下载、校验、执行一条命令。
- 后台任务与网页会话分离、互斥锁、状态文件、日志、备份当前包及 SHA256、失败回退。恢复失败必须显示 recovery-required，保留 SSH 和原生 LuCI。
- PWA 缓存与路由器软件更新独立，不更新 OpenWrt 固件。
- 当前只目标适配 OpenWrt 25.12 APK，真实设备安装和在线更新尚需验证。不要使用 test.1–test.4 作为这套生命周期的起点。

CLI: mywrt status / check-update / update / rollback / repair / uninstall。

首次安装必须显式指定与发行说明一致的版本；SSH 同步安装、更新及回退使用临时副本执行，避免 APK 替换正在运行的更新器。安装与回退后均检查两个 APK 的实际版本，而不只检查软件包是否存在。
