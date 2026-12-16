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

## 已确认品牌资源
- 来源：用户上传项目文件 `mywrt-logo.webp`（1024×1024）。源文件 SHA256: `058b15b8cce6c6f58ade07afc22a784143539c50234631ed1f5e828cc6bbb31e`。正式工程 SVG 是从原图白色轮廓采样得到的矢量派生，不是独立重新设计，背景取原图中位色 #1d1e22。原始 WebP 保留在项目来源，不在本次提交中复制。
- 标准 192/512 PNG、iOS 180 PNG 和 16/32 favicon 保持原构图；maskable 512 图标按中心 88% 缩放标志，背景铺满，不预裁圆角，标志全部位于 Android maskable 半径 40% 安全区。主题内品牌图标用同一 SVG，CSS 仅调整显示尺寸及圆角。
- 图标资源纳入生产构建静态白名单及尺寸/不透明度/安全区检查。根入口重构时保留同一套资源并更新引用基路径，不修改图形。不同平台已安装旧 PWA 的系统图标更新时机由浏览器/OS 决定。
