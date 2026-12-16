# MyWrt PWA 缓存与更新策略

## 用户确认的 test.6 目标

- 浏览器与 PWA 安装入口均为路由器原管理根路径 /；manifest 的 id、start_url、scope 均为 /。不得要求打开 /mywrt/。
- 静态文件统一部署于 /luci-static/mywrt/；根路径返回同一静态 App Shell，不含认证数据。
- 根作用域 Service Worker 只处理根路径 GET 导航和构建生成的静态文件白名单。不得 intercept /ubus、/cgi-bin/luci、其他主题或插件资源，也不得缓存任何动态 HTML、POST、认证信息、Cookie、Session Token。
- 本地优先加载已缓存的 App Shell 和静态资产、后台更新；根导航必须验证当前主题并避免切换其他主题后仍被旧缓存接管。根导航的本地优先与主题切换一致性须通过离线、在线、切换和卸载测试后才交付。禁止用 cache-first 无条件接管整个 origin。
- 不在离线状态排队执行管理指令；安全时机切换新版本，不强制打断表单。
- PWA 安装及 Service Worker 需要可信 HTTPS。普通局域网 HTTP 仍提供相同响应式 Web UI，不改变证书或暴露管理端口。

## test.6 根入口实现

- Manifest 位于 /luci-static/mywrt/manifest.json，id/start_url/scope 均为 /。Worker 脚本 /mywrt-sw.js，scope /；构建白名单只含 /luci-static/mywrt/ 下的静态文件。旧 /mywrt/ worker 只在确认脚本 URL 为旧 MyWrt 时注销，不覆盖其他应用已有的根 worker。
- 在线根导航先以 no-store 请求根 URL，核实 X-MyWrt-Shell: 1，再取本地缓存 Shell；其他主题响应原样交给浏览器并注销 MyWrt worker/清理 MyWrt 缓存。网络请求失败时回退静态缓存，绝不离线提交配置。根导航需要一次轻量主题检查，防止在线主题切换被旧缓存覆盖。
- 不缓存根动态响应或认证数据；静态文件以 omit credentials、禁止重定向的方式预缓存，任意文件失败则放弃本次缓存。版本资源仍采用安全时机更新。

## 最终确认品牌资源（2026-12-16）

- 唯一来源：用户提供的 `MyWrt-logo 最终确定版.zip`，不再使用旧 WebP 或手工描摹图。
- `assets/brand/mywrt-logo.svg` 为 Illustrator 原始文件，按原字节复制至正式工程 `frontend/public/icons/logo.svg`。原始 AI 和 2134×2134 PNG 的归档及校验见 `assets/brand/README.md`。
- 构建自动从此 SVG 渲染 16/32 favicon、180 iOS、192/512 标准 PWA 以及 512 maskable 图标。背景严格使用原稿 #1c1e22；普通图标不改变构图，maskable 仅做 88% 居中缩放以保留裁切安全区。
- 禁止手工描摹或使用上一个 Logo 的 PNG。生产构建校验原始 SVG SHA256、PNG 尺寸、不透明度、背景与 maskable 安全区；图标加入静态缓存白名单。已安装 PWA 的系统图标刷新时机由浏览器/OS 决定。

## test.7 离线体验修正

- test.6 仅缓存静态文件，App.vue 仍以内存 Session 为主界面入口；冷启动会落入登录页。test.7 将界面状态与认证/连接分离，离线或路由器不可达时保留五页导航和离线提示。
- 仅保存 `mywrt.ui.opened=1` 界面偏好；不是登录凭据。冷启动无 Session 时不发敏感 RPC，恢复联网后通过根 HEAD 检查真实路由器，必要时在 App 内重新登录。仍在内存中的有效会话通过 rpcd 校验后自动恢复数据。
- 断开连接暂停轮询、清除敏感内存数据和失效请求结果；不显示虚假的零值或在线状态。不缓存密码、Token、路由器配置或设备列表，不排队离线管理操作。
