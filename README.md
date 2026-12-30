# 个人工作台 · 手机版 PWA

**在线地址（GitHub Pages）：** https://xun2005.github.io/personal-workbench-pwa/

iPhone / iPad 用法：用 **Safari** 打开上面的地址 → 点「分享」→「添加到主屏幕」→ 从主屏幕打开（首次联网打开后即可离线使用）。

- 版本：手机版 0.8.0（同一份 `mobile/www` 静态站点）
- 内容：`index.html`、`manifest.webmanifest`、`sw.js`（离线 Service Worker，缓存 63 个文件）、`assets/`、`icons/`、`vendor/`、`app.ico`
- 数据只保存在你自己这台设备的浏览器里（localStorage + IndexedDB）；链接是公开页面，但每个人看到的是自己本机的数据
- 云同步（0.8.0 起，可选）：App 内「更多 → 系统设置 → 云同步（GitHub 私有备份）」：手机和平板填同一套 GitHub 私有仓库 / 细粒度令牌（仅该仓库 Contents 读写）/ 同步密码；数据在手机上用同步密码 AES-GCM 加密后才上传到私有仓库，两台设备按 id 合并，支持自动同步；令牌与同步密码只存在各设备本地，不进入导出备份（详见《苹果手机使用说明书》第七节）
- 重要：请定期在 App 内「更多 → 数据与互传 → 导出全量 JSON」备份（换网址 / 清除 Safari 数据 / 删除主屏幕 App 都可能丢数据）；云同步是额外的加密备份，不代替导出
- 限制：PWA 版没有二维码局域网互传（请用 JSON 备份或云同步）、PDF 走 Safari 打印、没有系统级通知

## 如何更新这个站点

1. 在本地 `personal-workbench/mobile` 执行 `node build-www.mjs` 重新生成 `www`（含新的 `sw.js`，缓存名带版本号 + 构建时间戳）；
2. 把新的 `www` 里全部文件覆盖到本仓库根目录并提交（Pages 会自动重新构建）；
3. 手机联网打开一次即可拿到新版本（Service Worker 网络优先更新缓存）。

源码（桌面版 + 手机版工程 + 说明书）在本地工作区，不在此仓库。
