# 安装、主题切换与验收

## test.6

仅在 GitHub Release 已发布且构建/CI 完整通过后使用对应发行说明的 SHA256 校验一键安装命令。test.6 使用标准 APK、MyWrt 自有 LuCI 模板、唯一根首页 / 与根 PWA，保留镜像回退。无需独立服务器或代理软件。

- 已安装 test.5：先在 LuCI 系统 → 系统 → 语言和界面切回原主题（例如 MaoFan），通过 SSH 执行 `mywrt uninstall`，确认原管理界面正常；再执行 test.6 的发布命令。旧 updater 不能安全识别新路径，不进行跨架构网页升级。
- 安装注册 MyWrt，保留当前主题；用户在原生系统设置中选择 MyWrt，保存应用，再访问路由器 IP 或管理域名的根路径。MyWrt 激活时根路径返回 HTTP 200 及 X-MyWrt-Shell: 1，不跳转 /mywrt/。
- 安装器在下载/安装前检查标准 uHTTPd 根目录、原厂首页、CGI 前缀、索引及待提交配置。未知自定义配置或待提交配置拒绝修改；仅保存与调整 uhttpd.main.index_page，不覆盖原厂文件或更改网络、TLS、SSH。
- 可信 HTTPS 才能安装 PWA 和使用 Service Worker；普通 HTTP 提供相同网页 UI。
- 在 MyWrt 内通过系统主题设置切回其他主题；原生兼容功能可能需重新验证 LuCI 会话。卸载用 `mywrt uninstall`，恢复原索引及可用主题。
- 真机验收：根地址无跳转、三端布局、原 Logo、PWA 安装和离线、主题切换/卸载、第三方插件表单、登录权限、无代理下载、后续版本升级及回退。没有实机结果不得标记为通过。

## 历史版本

test.5 独立 /mywrt/ 入口不符合已确认架构，不再作为推荐首次安装版本。
