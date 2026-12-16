# MyWrt PWA 缓存与更新策略 (`docs/PWA.md`)

## 1. Web App Manifest
- 文件：`frontend/public/manifest.json`（部署至 `/www/mywrt/manifest.json`）。
- 配置：`id: "/mywrt/"`、`scope: "./"`、`start_url: "./?source=pwa"`、`display: "standalone"`。
- 图标：由已确认的原型 `logo.svg` 直接渲染生成 `icon-192.png`、`icon-512.png`、`maskable-512.png` 与 `apple-touch-icon-180.png`。

## 2. Service Worker 作用域与缓存白名单
- 模板：`frontend/src/pwa/sw-template.js`，构建期由 `frontend/build/pwa-plugin.ts` 注入显式静态文件白名单 `PRECACHE` 与基于内容 SHA-256 的 `CACHE_VERSION`。
- **作用域严格限定在 `/mywrt/`**，绝不拦截 `/cgi-bin/luci`、`/ubus` 或其他同源路径。
- **永不缓存**：所有非 `GET` 请求、任何带未知查询参数的非导航请求、以及任何不在构建静态白名单内的响应（包括所有 RPC 接口与会话凭据）。

## 3. 本地优先与离线体验
- 导航请求（`req.mode === 'navigate'`）优先从本地静态缓存返回 App Shell（`index.html`），离线时仍可打开框架并切换页面；若尚未缓存则返回 `offline.html`。
- 路由器断连时顶部显示明确离线横幅，暂停实时数据展示与管理操作，**不伪造数据、不队列化管理指令**。

## 4. 静默更新与安全切换
1. 浏览器检测到新的 `sw.js` 后在后台下载全部新静态资源；任一文件下载失败则中止安装，继续保留旧版本。
2. 新版本进入 `waiting` 状态后，页面显示温和的“发现新版本，点击刷新切换”提示。
3. 仅在用户主动点击切换时发送 `SKIP_WAITING` 激活新版本并清理旧缓存，避免在表单编辑期间强行刷新。

## 5. HTTPS 与安全上下文要求
- Service Worker 与浏览器 PWA 安装能力要求安全上下文（可信 HTTPS 或 `localhost`）。
- 局域网普通 HTTP 访问仍可使用完整的 MyWrt 网页管理界面，但浏览器不会注册 Service Worker；MyWrt 不会要求关闭浏览器安全策略、不会擅自替换路由器的 HTTPS 证书，也不会自动向公网暴露管理端口。
