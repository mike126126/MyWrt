# 测试与验收体系 (`docs/TESTING.md`)

## 1. 自动化测试命令
```bash
cd frontend
npm run typecheck   # TypeScript 严格类型检查
npm run lint        # ESLint（含 vue/no-v-html 安全规则）
npm run test        # Vitest 单元、API、安全与页面集成测试
npm run build       # 生产构建 + 体积/隔离审计
npm run build:mock  # 独立视觉对比 Mock 构建
npm run test:e2e    # Playwright 7 分辨率视觉对比、移动端手势与 PWA 离线测试
```

## 2. 自动化测试覆盖范围
- **解析与计算**：CPU jiffies 增量与重置、WAN 字节计数器增量/重置/切口、设备 MAC 去重（DHCP 租约不等于在线）、固件与包管理识别、第三方插件发现。
- **API 客户端**：未登录拦截、错误密码、会话过期（`-32001`/`-32002` 区分 ACL 拒绝）、只读重试与写操作禁止自动重试、畸形响应处理。
- **安全检查**：XSS 负载转义、`localStorage` 零凭据、Service Worker 作用域与非 GET/RPC 排除、ACL 无未认证授权、生产包零 Mock 标记。
- **浏览器 E2E 与视觉对比**：`375x812`、`390x844`、`430x932`、`768x1024`、`1024x768`、`1440x900`、`1920x1080` 七组分辨率对比 `prototype/v0.1/`，移动端跟手滑动与首尾循环，以及生产包 Service Worker 离线 App Shell 验证。

## 3. 实机验收（Radxa E20C）
云端构建环境无法直接访问家庭内网设备，20 项实机验收需由用户在局域网内完成，未实测项一律标记为 `NOT TESTED`。
