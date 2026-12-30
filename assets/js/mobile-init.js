/* 手机端标志：共享视图/组件据此启用手机交互（桌面端没有这个标志，行为不变） */
window.__WB_MOBILE__ = true;
if (document.documentElement) document.documentElement.classList.add('wb-mobile');

/* 给原生插件建立 JS 代理（不打包 npm JS 包，直接用 Capacitor 的 registerPlugin） */
try {
  const Cap = window.Capacitor;
  if (Cap && Cap.registerPlugin) {
    for (const name of ['Filesystem', 'Share', 'App', 'LanSync', 'DocExport']) {
      try { if (!Cap.Plugins[name]) Cap.registerPlugin(name); } catch (e) { /* 忽略 */ }
    }
  }
} catch (e) { /* 忽略 */ }
import * as store from './lib/store.js';
/* 手机端首次启动：笔记默认用内置笔记库（手机 WebView 不走文件夹直连） */
try {
  store.update(d => {
    d.notesUI = d.notesUI || {};
    d.notesUI.slots = d.notesUI.slots || {};
    for (const slot of ['work', 'know']) {
      const s = d.notesUI.slots[slot] || (d.notesUI.slots[slot] = { recent: {}, recentOrder: [], last: null, source: '' });
      if (!s.source) s.source = 'mem';
    }
  });
} catch (e) { /* 忽略 */ }
/* PWA：浏览器 / 主屏幕里注册离线缓存 Service Worker；Android 安装包（Capacitor 原生）不注册 */
try {
  const nativeApp = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!nativeApp && secure && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => { /* 预览或不支持时忽略 */ });
    });
  }
} catch (e) { /* 忽略 */ }
