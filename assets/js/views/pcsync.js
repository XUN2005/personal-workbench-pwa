import * as store from '../lib/store.js';
import * as syncCore from '../lib/sync-core.js';
import { esc, toast, rerender } from '../lib/ui.js';

export const meta = { key: 'pcsync', title: '数据与互传', sub: '电脑显示二维码 · 手机扫码互传（同一个 Wi-Fi）' };

let activeKey = null;
let activeToken = null;
let activeUrl = '';
let pollTimer = null;
let busy = false;
let viewRoot = null;
let qrHtml = '';
let qrData = '';
let statusText = '';

function wbToken() {
  const m = document.querySelector('meta[name="wb-token"]');
  return m ? m.getAttribute('content') : '';
}

async function api(url, body) {
  let r;
  try {
    r = await fetch(url, body === undefined
      ? { headers: { 'X-WB-Token': wbToken() } }
      : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WB-Token': wbToken() }, body: JSON.stringify(body || {}) });
  } catch { throw new Error('连不上本机服务（127.0.0.1）'); }
  let j;
  try { j = await r.json(); } catch { throw new Error('本机服务返回了异常响应（HTTP ' + r.status + '）'); }
  if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}

function setStatus(msg) {
  statusText = msg || '';
  const el = viewRoot && viewRoot.querySelector('#pcSyncStatus');
  if (el) el.textContent = statusText;
}

function paint() {
  if (!viewRoot) return;
  const box = viewRoot.querySelector('#pcQr');
  if (box) { box.innerHTML = qrHtml; if (qrData) box.setAttribute('data-qr', qrData); else box.removeAttribute('data-qr'); }
  const u = viewRoot.querySelector('#pcSyncUrl');
  if (u) u.textContent = activeUrl ? ('同一 Wi-Fi 下，用手机「数据与互传 → 扫码同步」扫这个二维码（地址 ' + activeUrl + '）') : '';
  const sb = viewRoot.querySelector('#pcStopBtn');
  if (sb) sb.hidden = !activeKey;
  const st = viewRoot.querySelector('#pcStartBtn');
  if (st) st.disabled = !!activeKey;
  setStatus(statusText);
}

async function stopSync(silent) {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  activeKey = null; activeToken = null; activeUrl = '';
  try { await api('/api/lan/stop', {}); } catch { /* 服务不在也无妨 */ }
  if (!silent) {
    qrHtml = ''; qrData = ''; statusText = '';
    paint();
  }
}

async function startSync() {
  if (activeKey) return;
  if (typeof window.qrcode !== 'function') { toast('二维码库没有加载，刷新页面再试', 'warn'); return; }
  try {
    activeKey = syncCore.randomKey();
    activeToken = syncCore.randomToken();
    const snapshot = { __app: 'personal-workbench', kind: 'sync', v: 1, data: store.load() };
    const payload = await syncCore.encryptWithKey(snapshot, activeKey);
    const res = await api('/api/lan/start', { token: activeToken, payload });
    activeUrl = 'http://' + res.ip + ':' + res.port;
    const qr = { app: 'personal-workbench', v: 1, url: activeUrl, token: activeToken, key: syncCore.b64(activeKey) };
    try {
      const q = window.qrcode(0, 'M');
      q.addData(JSON.stringify(qr));
      q.make();
      qrHtml = q.createSvgTag({ cellSize: 4, margin: 2 });
      qrData = JSON.stringify(qr);
    } catch (err) { qrHtml = '<div class="hint">二维码生成失败</div>'; qrData = ''; }
    statusText = '等待手机扫码…（离开本页或 15 分钟无操作会自动关闭）';
    paint();
    pollTimer = setInterval(pollOnce, 1200);
  } catch (e) {
    activeKey = null; activeToken = null; activeUrl = '';
    qrHtml = '';
    setStatus('启动失败：' + ((e && e.message) || e));
    toast('启动失败', 'warn');
  }
}

async function pollOnce() {
  if (!activeKey || busy) return;
  busy = true;
  try {
    const r = await api('/api/lan/poll');
    if (r && r.items && r.items.length) {
      for (const p of r.items) {
        const remote = await syncCore.decryptWithKey(p, activeKey);
        const merged = syncCore.mergeData(store.load(), (remote && remote.data) || {});
        store.importAll(JSON.stringify({ data: merged }));
        const next = await syncCore.encryptWithKey({ __app: 'personal-workbench', kind: 'sync', v: 1, data: store.load() }, activeKey);
        await api('/api/lan/payload', { payload: next });
        statusText = '已与手机同步 ✔ 数据已合并（' + new Date().toLocaleTimeString('zh-CN') + '）';
        toast('同步完成，数据已更新', 'ok', 3000);
      }
      try { rerender(); } catch { /* 忽略 */ }
      paint();
    }
  } catch (e) {
    setStatus('处理手机数据失败：' + ((e && e.message) || e));
  } finally { busy = false; }
}

export function mount(root) {
  viewRoot = root;
  root.innerHTML = `
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>扫码互传</div><span class='hint'>电脑显示二维码 · 手机扫码</span></div>
      <ol class='sync-steps'>
        <li>手机和电脑连同一个 Wi-Fi（手机用「个人工作台」App，打开「数据与互传」页面）。</li>
        <li>电脑点下面的「生成同步二维码」，手机点「扫码同步」对准屏幕上的二维码拍照。</li>
        <li>手机读取电脑数据并与本机合并，再把合并结果回传给电脑；两台设备保持一致。</li>
      </ol>
      <div class='row wrap mt8'>
        <button class='btn primary' id='pcStartBtn'>生成同步二维码</button>
        <button class='btn sm' id='pcStopBtn' hidden>停止等待</button>
      </div>
      <div class='sync-qr' id='pcQr'></div>
      <div class='sync-url' id='pcSyncUrl'></div>
      <div class='sync-status' id='pcSyncStatus'></div>
      <div class='hint mt8'>只在点击后临时开启一个局域网端口，离开本页 / 停止 / 15 分钟无操作自动关闭；数据用一次性密钥加密，不经过任何服务器。合并规则与手机端一致：按 id 合并、同一条取更新时间较新的，<b>删除不会传播</b>。</div>
    </div>
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>电脑端本机备份</div><span class='hint'>JSON · 与手机版互通</span></div>
      <div class='hint'>左下角「备份与导出」可以导出 / 导入全量 JSON（手机版「数据与互传」导出的 JSON 同样可以在这里导入）。</div>
    </div>
  `;
  root.querySelector('#pcStartBtn').addEventListener('click', startSync);
  root.querySelector('#pcStopBtn').addEventListener('click', () => stopSync(false));
  paint();
  // 进入页面时若服务已停（例如从托盘点开后重启），这里不会自动开启，需要用户点按钮
}

window.addEventListener('hashchange', () => {
  if (location.hash.replace(/^#\//, '').split('?')[0] !== 'pcsync') stopSync(true);
});
