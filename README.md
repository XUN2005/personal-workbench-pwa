# 个人工作台 · 手机版 PWA

**在线地址（GitHub Pages）：** https://xun2005.github.io/personal-workbench-pwa/

iPhone / iPad 用法：用 **Safari** 打开上面的地址 → 点「分享」→「添加到主屏幕」→ 从主屏幕打开（首次联网打开后即可离线使用）。

- 版本：手机版 0.7.0（同一份 `mobile/www` 静态站点）
- 内容：`index.html`、`manifest.webmanifest`、`sw.js`（离线 Service Worker，缓存 61 个文件）、`assets/`、`icons/`、`vendor/`、`app.ico`
- 数据只保存在你自己这台设备的浏览器里（localStorage + IndexedDB），本页面不上传、不联网；链接是公开页面，但每个人看到的是自己本机的数据
- 重要：请定期在 App 内「更多 → 数据与互传 → 导出全量 JSON」备份（换网址 / 清除 Safari 数据 / 删除主屏幕 App 都可能丢数据）
- 限制：PWA 版没有二维码局域网互传（请用 JSON 备份互传）、PDF 走 Safari 打印、没有系统级通知

## 如何更新这个站点

1. 在本地 `personal-workbench/mobile` 执行 `node build-www.mjs` 重新生成 `www`（含新的 `sw.js`，缓存名带构建时间）；
2. 把新的 `www` 里全部文件覆盖到本仓库根目录并提交（Pages 会自动重新构建）；
3. 手机联网打开一次即可拿到新版本（Service Worker 网络优先更新缓存）。

源码（桌面版 + 手机版工程 + 说明书）在本地工作区，不在此仓库。
