# 构建和发布

使用目标 OpenWrt 25.12.6 rockchip/armv8 官方 SDK、Node.js 22、Python 3。
`cd frontend && npm ci && npx playwright install --with-deps chromium && npm run typecheck && npm run lint && npm run test && npm run build`。
前端开发与构建前自动执行 `npm run icons`，直接渲染最终原始 SVG，生成本地 favicon/PWA PNG，不再使用旧图标。Playwright Chromium 仅在开发与 CI 环境安装，不进入路由器软件包。
在仓库根目录设置 OPENWRT_SDK_DIR、MYWRT_SEMVER、MYWRT_PKG_VERSION、MYWRT_PKG_RELEASE 后执行 scripts/build/build-packages.sh。输出两个 APK、自包含 install.sh 和 SHA256SUMS。
发布工作流使用 GitHub 自动提供的 GITHUB_TOKEN，无自定义 Secrets。先创建草稿、上传并核验资产摘要，再发布预发行版；不得覆盖已发布资产或标签。
历史签名测试版本的文件只作为历史参考。实际构建、集成测试和 E20C 验收以可复核的日志为准。

在 `develop` 提交或修改 `.github/release-request.txt`（单行合法预发行 tag）也可显式触发发布。不因其他代码提交自动发布；构建和审计通过后才创建指向本次构建提交的 tag，校验 Release 资产后发布。既有 tag 或 Release 不得覆盖。仍支持手动 tag 和 workflow_dispatch 路径。

发布时直接使用创建草稿响应中的 Release ID 上传及校验资产，并通过同一 ID 发布，不依赖草稿列表的即时可见性。test.4 的一次性恢复工作流仅使用原始构建产物和既有 Tag/Release ID，逐项校验后发布，不重建或覆盖资产。

发布后自动将已发布版本的精简元数据写入 `release-metadata` 分支供 jsDelivr HTTPS CDN 读取；不改 main，不需要自定义凭据。发布目录失败或 CDN 延迟必须如实报告。首次安装器嵌入 APK 摘要，与版本目录独立。
