/* 手机端云同步自动调度：打开 App / 改完数据后 / 回到前台 / 网络恢复时自动合并同步
   只负责调度与刷新界面；真正的加密上传与合并都在 lib/cloud-sync.js 里 */
import * as cloud from './lib/cloud-sync.js';
import { toast } from './lib/ui.js';

let timer = null;
let lastRunAt = 0;

function autoReady() {
  try {
    const cfg = cloud.loadConfig();
    return !!(cfg.auto && cloud.isConfigured(cfg));
  } catch (e) { return false; }
}

/* 用远端合并结果刷新当前页面：设置页有表单、弹窗打开或正在输入时不刷新，避免把输入冲掉 */
function refreshUi() {
  try {
    if (document.querySelector('#modalWrap .modal-mask')) return;
    const key = (location.hash.replace(/^#\//, '') || 'home').split('?')[0];
    if (key === 'system') return;
    const ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    window.dispatchEvent(new Event('hashchange'));
  } catch (e) { /* 忽略 */ }
}

async function run(reason) {
  if (!autoReady() || cloud.isSyncing()) return;
  lastRunAt = Date.now();
  window.__wbCloudApplying = true;
  try {
    const res = await cloud.cloudSync('merge');
    if (res && res.applied) {
      toast('已从云端同步最新数据', 'ok', 2200);
      refreshUi();
    }
  } catch (e) {
    /* 自动同步失败保持安静：错误已经记录在 wb.cloud.v1.lastError，设置页可以看到；下次自动重试 */
  } finally {
    window.__wbCloudApplying = false;
  }
}

function schedule(ms) {
  if (!autoReady()) return;
  clearTimeout(timer);
  timer = setTimeout(() => run('timer'), ms);
}

/* 数据变化（保存事件）后延迟 20 秒再同步：连续编辑只传一次 */
window.addEventListener('wb:saved', () => {
  if (window.__wbCloudApplying) return;
  if (!autoReady()) return;
  schedule(20000);
});

/* 回到前台：如果已经超过 1 分钟没同步，2 秒后合并一次 */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!autoReady()) return;
  const last = Number(cloud.loadConfig().lastSyncAt) || 0;
  if (Date.now() - last > 60000) schedule(2000);
});

window.addEventListener('online', () => { if (autoReady()) schedule(2000); });

/* 打开 App 后先等页面和首次引导稳定，再同步；2 分钟内同步过就跳过 */
setTimeout(() => {
  if (!autoReady()) return;
  const last = Number(cloud.loadConfig().lastSyncAt) || 0;
  if (Date.now() - last > 120000) schedule(2500);
}, 2500);

/* 手动同步（设置页按钮）会由设置页自己调用 cloudSync；这里只负责自动调度 */
