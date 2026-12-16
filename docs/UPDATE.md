# MyWrt 在线升级架构设计 (`docs/UPDATE.md`)

## 1. 三类升级严格解耦
1. **PWA 静态资源升级**：由 `sw.js` 后台下载并校验全部静态文件，完成后等待用户点击安全切换，绝不打断表单编辑。
2. **MyWrt 软件包在线升级**：升级路由器端 `mywrt-core` 与 `luci-theme-mywrt` 软件包（本文件重点）。
3. **OpenWrt 系统固件升级**：操作系统级刷机，与 MyWrt 升级完全独立，alpha.1 禁止执行。

## 2. 发布清单格式（Manifest Schema）
未来托管于 GitHub Releases（支持国内加速镜像回退直连，镜像仅作下载通道）：
```json
{
  "channel": "stable",
  "version": "0.1.0",
  "releaseDate": "2026-12-31T00:00:00Z",
  "minOpenWrtVersion": "25.12.0",
  "changelog": ["更新条目"],
  "architectures": {
    "noarch": {
      "filename": "luci-theme-mywrt-0.1.0-r1.apk",
      "sha256": "<64-hex>",
      "size": 102400,
      "signatureUrl": "https://github.com/mike126126/MyWrt/releases/download/v0.1.0/manifest.json.sig",
      "mirrors": ["https://..."]
    }
  }
}
```

## 3. 安全校验与状态机
状态机：`unconfigured` → `idle` → `checking` → `up-to-date` | `available` → `downloading` → `verifying` → `installing` → `completed` | `failed`。
- **强签名校验**：使用内置公钥验证清单签名（如 `usign` / `apk` 公钥）与软件包 SHA-256，绝不下载执行未经验证的任意 Shell 脚本。
- **安装前检查与回退**：校验磁盘空间、包架构与依赖；安装前记录当前已安装版本，安装失败或验收失败时可回退至旧版本包并触发 PWA 缓存同步刷新。

## 4. alpha.1 当前状态
由于尚未发布正式签名公钥与线上发布清单，当前版本将在线升级状态诚实标记为 `unconfigured`（暂未启用），仅展示当前版本、渠道结构及 SSH 手动升级指引，不伪造发现新版本或升级成功。
