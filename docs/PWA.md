# MyWrt PWA 缓存与更新策略

## 用户确认的 test.6 目标

- 浏览器与 PWA 安装入口均为路由器原管理根路径 /；manifest 的 id、start_url、scope 均为 /。不得要求打开 /mywrt/。
- 静态文件统一部署于 /luci-static/mywrt/；根路径返回同一静态 App Shell，不含认证数据。
- 根作用域 Service Worker 只处理根路径 GET 导航和构建生成的静态文件白名单。不得 intercept /ubus、/cgi-bin/luci、其他主题或插件资源，也不得缓存任何动态 HTML、POST、认证信息、Cookie、Session Token。
- 本地优先加载已缓存的 App Shell 和静态资产、后台更新；根导航必须验证当前主题并避免切换其他主题后仍被旧缓存接管。根导航的本地优先与主题切换一致性须通过离线、在线、切换和卸载测试后才交付。禁止用 cache-first 无条件接管整个 origin。
- 不在离线状态排队执行管理指令；安全时机切换新版本，不强制打断表单。
- PWA 安装及 Service Worker 需要可信 HTTPS。普通局域网 HTTP 仍提供相同响应式 Web UI，不改变证书或暴露管理端口。

## 当前 test.5 状态

旧版 manifest 和 Service Worker 仍以 /mywrt/ 为范围；该实现只用于历史过渡测试，不能作为新架构的验收依据。迁移时必须清理旧 MyWrt 专属注册与缓存，不得影响其他应用。

## 最终确认品牌资源（2026-12-16）

- 唯一来源：用户提供的 `MyWrt-logo 最终确定版.zip`，不再使用旧 WebP 或手工描摹图。
- `assets/brand/mywrt-logo.svg` 为 Illustrator 原始文件，按原字节复制至正式工程 `frontend/public/icons/logo.svg`。原始 AI 和 2134×2134 PNG 的归档及校验见 `assets/brand/README.md`。
- 构建自动从此 SVG 渲染 16/32 favicon、180 iOS、192/512 标准 PWA 以及 512 maskable 图标。背景严格使用原稿 #1c1e22；普通图标不改变构图，maskable 仅做 88% 居中缩放以保留裁切安全区。
- 禁止手工描摹或使用上一个 Logo 的 PNG。生产构建校验原始 SVG SHA256、PNG 尺寸、不透明度、背景与 maskable 安全区；图标加入静态缓存白名单。已安装 PWA 的系统图标刷新时机由浏览器/OS 决定。
