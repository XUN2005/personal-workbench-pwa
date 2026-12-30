/* 手机端更新提示：打开 App 自动检查 update.json；有新版本时在「更多」Tab、更多宫格的系统设置、以及设置页显示红点
   用户点设置页里的「立即更新」才真正更新（更新前先备份）；这里只负责检查与提示、更新后校验提示 */
import * as upd from './lib/app-update.js';
import { toast } from './lib/ui.js';

function moreTab() { return document.querySelector('#mobileTabbar [data-mtab="hub"]'); }

function addTabDot() {
  const a = moreTab();
  if (!a) return;
  if (a.querySelector('.m-tab-dot')) return;
  const dot = document.createElement('span');
  dot.className = 'm-tab-dot';
  dot.setAttribute('aria-label', '有更新');
  a.appendChild(dot);
}
function addHubDot() {
  const tile = document.querySelector('.hub-item[href="#/system"]');
  if (!tile) return;
  if (tile.querySelector('.m-red-dot')) return;
  const name = tile.querySelector('.hub-name') || tile;
  const dot = document.createElement('span');
  dot.className = 'm-red-dot';
  dot.setAttribute('aria-label', '有更新');
  name.appendChild(dot);
}
function removeDots() {
  document.querySelectorAll('.m-tab-dot').forEach(el => el.remove());
  document.querySelectorAll('.hub-item[href="#/system"] .m-red-dot').forEach(el => el.remove());
}

export function paintUpdateBadges(info) {
  window.__wbUpdateInfo = info || null;
  const available = !!(info && info.available);
  const dot = document.querySelector('#updRedDot');
  if (dot) dot.hidden = !available;
  if (!available) { removeDots(); return; }
  addTabDot();
  addHubDot();
}
window.__wbUpdatePaint = paintUpdateBadges;

/* 页面重绘（切到更多 / 设置页）后把红点补上 */
window.addEventListener('hashchange', () => {
  if (window.__wbUpdateInfo && window.__wbUpdateInfo.available) paintUpdateBadges(window.__wbUpdateInfo);
});

/* 更新后校验：新版页面打开时运行，提示是否成功，并清理 pending */
(function verifyAfterReload() {
  try {
    const v = upd.verifyAfterUpdate();
    if (!v) return;
    if (v.updated) {
      if (v.ok) toast('已更新到 ' + v.to + '，数据保留完好', 'ok', 3600);
      else toast('已更新到 ' + v.to + '，但读取本机数据异常：请在 设置 → 关于 里恢复更新前快照', 'warn', 5200);
      const resEl = document.querySelector('#updResult');
      if (resEl) resEl.textContent = '上次更新校验：' + (v.ok ? '数据正常' : '读取本机数据异常，可点「恢复更新前快照」') + '（' + (v.from || '?') + ' → ' + (v.to || '?') + '）';
    } else if (v.stillOld) {
      toast('更新还没生效（当前仍是 ' + v.current + '），请联网后在 设置 → 关于 里再点一次「立即更新」', 'warn', 4200);
    }
  } catch (e) { /* 忽略 */ }
})();

let autoTimer = null;
async function autoCheck() {
  if (navigator.onLine === false) return;
  try {
    const info = await upd.checkForUpdate({ silent: true });
    if (!info) return;
    window.__wbUpdateInfo = info;
    paintUpdateBadges(info);
    window.dispatchEvent(new CustomEvent('wb:update-info', { detail: info }));
  } catch (e) { /* 自动检查失败保持安静 */ }
}
function scheduleAutoCheck(ms) { clearTimeout(autoTimer); autoTimer = setTimeout(autoCheck, ms); }

/* 打开 App 后自动检查（延迟一点，别和首次引导抢弹窗） */
scheduleAutoCheck(2800);
window.addEventListener('online', () => scheduleAutoCheck(1800));
