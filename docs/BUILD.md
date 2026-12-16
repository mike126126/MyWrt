# 构建规范 (`docs/BUILD.md`)

## 1. 前端生产构建
```bash
cd frontend
npm ci
npm run typecheck
npm run lint
npm run test
npm run build
```
构建产物输出到 `frontend/dist/`，自动生成：
- 压缩后的 JS/CSS 静态资源与 `index.html`
- `manifest.json`、`offline.html` 及 PNG 图标集
- `sw.js`（带显式静态白名单与 SHA-256 缓存版本号）与 `version.json`
- 自动执行 `scripts/postbuild.mjs` 审计（验证总体积 <= 2 MB 且不含任何 Mock 数据标记）

## 2. OpenWrt 25.12.6 APK 软件包构建
使用官方 OpenWrt 25.12.6 `rockchip/armv8` SDK（`openwrt-sdk-25.12.6-rockchip-armv8_gcc-14.3.0_musl.Linux-x86_64.tar.zst`）：

```bash
OPENWRT_SDK_DIR=/path/to/openwrt-sdk-25.12.6-rockchip-armv8_gcc-14.3.0_musl.Linux-x86_64 \
  ./scripts/build/build-packages.sh
```

脚本执行步骤：
1. 构建 `frontend/dist/` 生产静态包。
2. 将 `packages/mywrt-core` 与 `packages/luci-theme-mywrt` 注入 SDK。
3. 通过官方 SDK `make package/<pkg>/compile` 调用 `apk mkpkg` 生成标准 OpenWrt APK v3 软件包（`arch: noarch`，兼容 `aarch64_generic` 等所有架构）。
4. 输出 `.apk` 与 `SHA256SUMS` 至 `dist/packages/`，并使用 `apk adbdump` 验证包内路径。

## 3. IPK 未来兼容
两个包的 `Makefile` 均遵循标准 OpenWrt `BuildPackage` 规范；在 OpenWrt 24.10 及更早 SDK 下可直接编译输出 `.ipk`。
