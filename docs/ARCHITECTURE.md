# MyWrt 技术架构 (`docs/ARCHITECTURE.md`)

## 1. 总体分层

```text
手机 / 平板 / 电脑（同一套响应式 PWA 应用）
        │
        ▼
MyWrt PWA 前端 (/www/mywrt/, Vue 3 + TS + Vite + Router + Pinia)
  ├── App Shell + 本地静态缓存 (sw.js, 作用域 /mywrt/)
  ├── 5 个一级页面 + 完整原型功能目录 + 移动端跟手滑动
  └── Unified ApiClient (/ubus JSON-RPC 2.0, 内存会话)
        │
        ▼
MyWrt 兼容适配层 (mywrt-core + adapters/)
  ├── /usr/share/rpcd/ucode/mywrt (只读 ucode 扩展)
  ├── /usr/share/rpcd/acl.d/mywrt-core.json (最小权限 ACL)
  └── 固件/插件能力检测 (OpenWrt / ImmortalWrt / FanchmWrt)
        │
        ▼
OpenWrt 原生系统 (uHTTPd + ubus + rpcd + UCI + ucode + procd + LuCI)
```

## 2. 关键工程决策

- **零额外常驻进程**：静态资源直接由 OpenWrt 原生 `uHTTPd` 在 `/www/mywrt/` 提供服务；后端能力通过 `rpcd-mod-ucode` 加载，不引入 Node/Go/Python/Docker。
- **路由模式**：前端采用 `createWebHashHistory()`，无需修改 `uHTTPd` 的重写规则，也避免与 `/cgi-bin/luci` 冲突。
- **生产与模拟严格隔离**：`src/api/index.ts` 通过 `import.meta.env.MODE === 'mock'` 编译期分支选择传输层；生产构建（`npm run build`）经 Rollup Tree-shaking 彻底移除 `src/api/mock/transport.ts`，并由 `scripts/postbuild.mjs` 自动审计。
- **标准 LuCI 主题**：安装注册 MyWrt，保留当前主题；选择 MyWrt 后原管理首页通过主题模板进入 `/mywrt/` PWA。兼容页面使用独立的原生 LuCI 模板，系统主题设置可切换回其他主题。仅修改 `luci` 主题选项，不覆盖 `/www/index.html` 或任何网络配置。
