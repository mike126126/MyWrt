# MyWrt 技术架构

## 1. 用户确认的架构合同（test.6 起的强制目标）

MyWrt 是标准 LuCI 主题本身，不是在 OpenWrt 上额外部署的管理应用。test.5 虽已注册主题、实机独立 PWA 已能显示数据，但其 Bootstrap 兼容模板和 /mywrt/ 跳转入口未通过架构验收，不得延续。

```text
手机 / 平板 / 电脑 / 已安装 PWA
                │
                ▼
原路由器 IP 或管理域名首页 /
                │
                ▼
OpenWrt 原生主题选择（luci.main.mediaurlbase）
                │
        MyWrt 被选中
                ▼
同一 MyWrt App Shell（Vue / TS / Vite / Pinia）
  ├── 统一登录、五个一级页面、响应式布局
  ├── PWA manifest 启动地址 /，根 scope 下严格请求白名单
  ├── MyWrt 原生 LuCI 主题模板承载尚未迁移的功能与插件
  └── 同一 origin 的 /ubus，原生 rpcd ACL / UCI
                │
                ▼
OpenWrt / ImmortalWrt / FanchmWrt
```

## 2. 实施约束

- 标准注册、用户主动选择和卸载恢复，其他主题未选 MyWrt 时不受影响。
- 根路径直接返回 App Shell，不再从 LuCI 跳往 /mywrt/。静态资源放在 /luci-static/mywrt/（资源路径不是管理入口）。
- 不覆盖原厂 /www/index.html、/www/cgi-bin/luci 或其他主题文件；不引入额外守护进程。根入口可使用 uHTTPd 已支持的 index_page 机制，前提是验证现有配置、默认入口回退、HTTP/HTTPS 和安装/升级/卸载恢复。禁止未验证即修改用户设备。若有非标准首页配置，先检测并停止而不是强制覆盖。
- 原生兼容页面需要 MyWrt 自有 header/footer/sysauth 及主题样式，保留原生 LuCI 的实际业务逻辑、认证、菜单和配置提交。禁止 include Bootstrap 作为最终方案。
- PWA 的 id/start_url/scope 与根路径一致；只预缓存无凭据的静态 Shell 和白名单资产，禁止缓存 LuCI、RPC 或认证响应。根导航需保证切回其他主题后不会被 MyWrt 缓存劫持。离线启动策略需经过切换和断网用例验证。
- 不改原型、网络、DNS、防火墙、SSH、密码、HTTPS 证书、绑定域名；保留 test.5 的镜像回退、安装器内置摘要及在线升级机制。

## 3. 当前状态

test.5 是已发布但架构未验收的过渡版本。根入口响应逻辑将先独立实现及测试，随后才接入 APK 生命周期、根 PWA、兼容模板和实机验收。未接入的模块不得宣称完成或触发新 Release。
