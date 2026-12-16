# 构建和发布

使用目标 OpenWrt 25.12.6 rockchip/armv8 官方 SDK、Node.js 22、Python 3。
`cd frontend && npm ci && npm run typecheck && npm run lint && npm run test && npm run build`。
在仓库根目录设置 OPENWRT_SDK_DIR、MYWRT_SEMVER、MYWRT_PKG_VERSION、MYWRT_PKG_RELEASE 后执行 scripts/build/build-packages.sh。输出两个 APK、自包含 install.sh 和 SHA256SUMS。
发布工作流使用 GitHub 自动提供的 GITHUB_TOKEN，无自定义 Secrets。先创建草稿、上传并核验资产摘要，再发布预发行版；不得覆盖已发布资产或标签。
历史签名测试版本的文件只作为历史参考。实际构建、集成测试和 E20C 验收以可复核的日志为准。

在 `develop` 提交或修改 `.github/release-request.txt`（单行合法预发行 tag）也可显式触发发布。不因其他代码提交自动发布；构建和审计通过后才创建指向本次构建提交的 tag，校验 Release 资产后发布。既有 tag 或 Release 不得覆盖。仍支持手动 tag 和 workflow_dispatch 路径。
