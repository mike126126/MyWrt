# 开发环境与协作指南 (`docs/DEVELOPMENT.md`)

## 1. 环境要求
- Node.js >= 22，npm >= 10
- 构建 OpenWrt APK 软件包需 Linux x86_64 + 匹配目标版本的 OpenWrt 25.12.6 SDK + `zstd` / `make` / `gawk` / `file`

## 2. 日常开发命令
```bash
cd frontend
npm ci
npm run dev         # 启动本地 Mock 开发环境（http://127.0.0.1:5173/mywrt/）
MYWRT_ROUTER_URL=http://192.168.88.1 npm run dev:router  # 代理连接局域网真实路由器
npm run typecheck
npm run lint
npm run test
npm run build
```

## 3. 协作流程
1. 开发前阅读 `AGENTS.md` 与 `docs/`，确认当前分支为 `develop` 或自 `develop` 切出的 `feature/*` / `fix/*`。
2. 严禁修改 `prototype/v0.1/`。
3. 提交前确保 `typecheck`、`lint`、`test`、`build` 与原型校验全部通过，并更新 `CHANGELOG.md` 与相关文档。
4. 未经用户明确授权，禁止合并或推送至 `main`。
