import * as store from '../lib/store.js';
import * as syncCore from '../lib/sync-core.js';
import { esc, uid, modal, toast, confirmBox, today, download } from '../lib/ui.js';
import { capPlugins, shareTextFile } from '../lib/sharefile.js';
import * as att from '../lib/attachments.js';

export const meta = { key: 'sync', title: '数据与互传', sub: '本机备份 · 同一 Wi-Fi 设备互传' };

let lanListener = null;
let activeKey = null;
let activeToken = null;
let activeUrl = '';
let importMode = 'merge';
let viewRoot = null;

/* 资料库文件（IndexedDB）随备份 / 扫码互传一起走；单次合计上限（base64 字符数，约 24MB 原始文件） */
const MAX_ATTACH_B64 = 32 * 1024 * 1024;

async function collectAttachments() {
  const meta = store.load().files || [];
  const list = [];
  let total = 0, skipped = 0;
  for (const f of meta) {
    try {
      const blob = await att.get(f.id);
      if (!blob) { skipped++; continue; }
      const b64 = await att.blobToBase64(blob);
      if (total + b64.length > MAX_ATTACH_B64) { skipped++; continue; }
      list.push({ id: f.id, name: f.name || '', type: f.type || blob.type || '', data: b64 });
      total += b64.length;
    } catch (e) { skipped++; }
  }
  return { list, skipped };
}

async function applyAttachments(list) {
  let n = 0;
  for (const a of (Array.isArray(list) ? list : [])) {
    if (!a || !a.id || !a.data) continue;
    try { await att.put(String(a.id), att.base64ToBlob(a.data, a.type || '')); n++; } catch (e) { /* 单个失败继续 */ }
  }
  return n;
}

async function doExport() {
  try {
    const pwEl = viewRoot && viewRoot.querySelector('#expPw');
    const pw = pwEl ? pwEl.value : '';
    const wrapper = JSON.parse(store.exportAll());
    const atts = await collectAttachments();
    if (atts.list.length) wrapper.attachments = atts.list;
    let text = JSON.stringify(wrapper);
    if (pw) {
      if (pw.length < 6) { toast('备份密码至少 6 位', 'warn'); return; }
      const enc = await syncCore.encryptJSON(wrapper, pw);
      text = JSON.stringify({ __app: 'personal-workbench', enc: 1, v: 1, salt: enc.salt, iv: enc.iv, data: enc.data, iter: enc.iter });
    }
    await shareTextFile('工作台备份-' + today() + '.json', text, 'application/json;charset=utf-8');
    toast(pw ? '已导出加密备份（需要密码才能导入）' : '已导出明文备份（请妥善保管）', 'ok');
    if (atts.skipped) toast('有 ' + atts.skipped + ' 个资料库文件超过单次上限，未包含在备份里', 'warn', 3600);
  } catch (e) { toast('导出失败：' + ((e && e.message) || e), 'warn'); }
}

async function doImport(text, password) {
  try {
    let obj = JSON.parse(text);
    if (obj && obj.enc) {
      if (!password) throw new Error('这个备份需要密码');
      obj = await syncCore.decryptJSON(obj, password);
    }
    const data = obj && obj.data ? obj.data : obj;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('不是工作台备份文件');
    const remoteAtts = Array.isArray(obj.attachments) ? obj.attachments : [];
    const merged = importMode === 'replace' ? data : syncCore.mergeData(store.load(), data);
    store.importAll(JSON.stringify({ __app: 'personal-workbench', version: 1, data: merged }));
    if (importMode === 'replace') { try { await att.clear(); } catch (e) { /* 忽略 */ } }
    const got = await applyAttachments(remoteAtts);
    toast((importMode === 'replace' ? '已用备份覆盖本机数据' : '已合并导入（不删除本机内容）') + (got ? '，含 ' + got + ' 个资料库文件' : ''), 'ok');
    setTimeout(() => location.reload(), 350);
  } catch (e) { toast('导入失败：' + ((e && e.message) || e), 'warn', 3500); }
}

async function onImportFile(e) {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  e.target.value = '';
  let raw = '';
  try { raw = await f.text(); } catch (err) { toast('读取文件失败', 'warn'); return; }
  let obj = null;
  try { obj = JSON.parse(raw); } catch (err) { /* 不是 JSON */ }
  if (obj && obj.enc) {
    modal({
      title: '输入备份密码', okText: '解锁并导入',
      body: `<div class='hint mb8'>这个备份是加密的，请输入导出时设置的密码。</div><label class='field'><span>备份密码</span><input type='password' id='impPw' autocomplete='off'></label>`,
      onOk(body) {
        const pw = body.querySelector('#impPw').value;
        if (!pw) { toast('请输入密码', 'warn'); return false; }
        setTimeout(() => doImport(raw, pw), 30);
        return true;
      }
    });
    return;
  }
  doImport(raw, '');
}

async function importMarkdown(e) {
  const arr = [...(e.target.files || [])];
  e.target.value = '';
  if (!arr.length) return;
  let n = 0;
  for (const f of arr) {
    try {
      const text = await f.text();
      const rawName = String(f.name || 'note.md');
      let name = /\.md$/i.test(rawName) ? rawName : (rawName.replace(/\.[^.]+$/, '') + '.md');
      store.update(d => {
        d.notesDocs = d.notesDocs || [];
        const slot = 'work';
        let finalName = name; let i = 2;
        while (d.notesDocs.some(x => (x.slot || 'work') === slot && x.name === finalName)) finalName = name.replace(/\.md$/i, '') + ' (' + (i++) + ').md';
        d.notesDocs.unshift({ id: uid(), name: finalName, slot, content: text, updatedAt: Date.now() });
        const s = d.notesUI.slots[slot] || (d.notesUI.slots[slot] = { recent: {}, recentOrder: [], last: null, source: '' });
        s.source = 'mem';
      });
      n++;
    } catch (err) { /* 单个文件失败继续 */ }
  }
  toast('已导入 ' + n + ' 篇笔记到内置笔记库', 'ok');
  mount(viewRoot);
}

function setStatus(msg) {
  const el = viewRoot && viewRoot.querySelector('#syncStatus');
  if (el) el.textContent = msg || '';
}

async function stopSync(silent) {
  try { if (lanListener && lanListener.remove) await lanListener.remove(); } catch (e) { /* 忽略 */ }
  lanListener = null;
  try { const { LanSync } = capPlugins(); if (LanSync && LanSync.stopServer) await LanSync.stopServer({}); } catch (e) { /* 忽略 */ }
  activeKey = null; activeToken = null; activeUrl = '';
  if (!silent && viewRoot) {
    const box = viewRoot.querySelector('#syncQr'); if (box) box.innerHTML = '';
    const u = viewRoot.querySelector('#syncUrl'); if (u) u.textContent = '';
    const sb = viewRoot.querySelector('#syncStopBtn'); if (sb) sb.hidden = true;
    setStatus('');
  }
}

async function startSync() {
  const { LanSync } = capPlugins();
  if (!LanSync || !LanSync.startServer) { toast('设备互传需要 Android 安装包；网页 / PWA 版请用 JSON 备份导入导出', 'warn', 3200); return; }
  await stopSync(true);
  try {
    activeKey = syncCore.randomKey();
    activeToken = syncCore.randomToken();
    const atts = await collectAttachments();
    const snapshot = { __app: 'personal-workbench', kind: 'sync', v: 1, data: store.load(), attachments: atts.list };
    const payload = await syncCore.encryptWithKey(snapshot, activeKey);
    const res = await LanSync.startServer({ token: activeToken, payload });
    activeUrl = 'http://' + res.ip + ':' + res.port;
    const qr = { app: 'personal-workbench', v: 1, url: activeUrl, token: activeToken, key: syncCore.b64(activeKey) };
    const box = viewRoot && viewRoot.querySelector('#syncQr');
    if (box) {
      try { const q = window.qrcode(0, 'M'); q.addData(JSON.stringify(qr)); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 5, margin: 2 }); }
      catch (e) { box.textContent = '二维码生成失败'; }
    }
    const urlEl = viewRoot && viewRoot.querySelector('#syncUrl');
    if (urlEl) urlEl.textContent = '同一 Wi-Fi 下对方扫码即可（地址 ' + activeUrl + '）';
    const stopBtn = viewRoot && viewRoot.querySelector('#syncStopBtn'); if (stopBtn) stopBtn.hidden = false;
    setStatus('等待另一台设备扫码…' + (atts.skipped ? '（有 ' + atts.skipped + ' 个资料库文件超过上限，未包含）' : ''));
    lanListener = await LanSync.addListener('syncData', async ev => {
      try {
        const data = ev && (ev.payload || (ev.data && ev.data.payload));
        if (!data || !activeKey) return;
        const remote = await syncCore.decryptWithKey(data, activeKey);
        const merged = syncCore.mergeData(store.load(), (remote && remote.data) || {});
        store.importAll(JSON.stringify({ data: merged }));
        await applyAttachments(remote && remote.attachments);
        const outAtts = await collectAttachments();
        const next = await syncCore.encryptWithKey({ __app: 'personal-workbench', kind: 'sync', v: 1, data: store.load(), attachments: outAtts.list }, activeKey);
        await LanSync.setPayload({ payload: next });
        setStatus('已同步 ✔ 数据已合并（两台设备一致）');
        toast('同步完成，数据已更新', 'ok', 3000);
      } catch (e) { setStatus('处理对方数据失败：' + ((e && e.message) || e)); }
    });
  } catch (e) { setStatus('启动失败：' + ((e && e.message) || e)); toast('启动失败', 'warn'); }
}

async function onScanFile(e) {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  e.target.value = '';
  const { LanSync } = capPlugins();
  if (!LanSync || !LanSync.httpGet || !LanSync.httpPost) { setStatus('扫码同步需要 Android 安装包；网页版请用 JSON 备份导入 / 导出'); return; }
  try {
    setStatus('正在识别二维码…');
    const bmp = await createImageBitmap(f).catch(() => null);
    let w, h, pix;
    if (bmp) {
      w = bmp.width; h = bmp.height;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.drawImage(bmp, 0, 0);
      pix = ctx.getImageData(0, 0, w, h);
    } else {
      const url = URL.createObjectURL(f);
      const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('图片读不出来')); im.src = url; });
      w = img.naturalWidth; h = img.naturalHeight;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0);
      pix = ctx.getImageData(0, 0, w, h);
      URL.revokeObjectURL(url);
    }
    const code = window.jsQR(pix.data, w, h, { inversionAttempts: 'attemptBoth' });
    if (!code || !code.data) throw new Error('没有识别到二维码，请拍清楚一点');
    let qr; try { qr = JSON.parse(code.data); } catch (err) { throw new Error('这个二维码不是工作台的同步码'); }
    if (!qr || qr.app !== 'personal-workbench' || !qr.url || !qr.token || !qr.key) throw new Error('这个二维码不是工作台的同步码');
    setStatus('正在连接对方设备…');
    const resp = await LanSync.httpGet({ url: qr.url + '/snapshot?token=' + encodeURIComponent(qr.token) });
    if (!resp || resp.status !== 200) throw new Error('连接失败，请确认两台设备在同一 Wi-Fi、对方还停在二维码页面');
    const got = JSON.parse(resp.body || '{}');
    const key = syncCore.unb64(qr.key);
    const remote = await syncCore.decryptWithKey(got.payload, key);
    const merged = syncCore.mergeData(store.load(), (remote && remote.data) || {});
    store.importAll(JSON.stringify({ data: merged }));
    await applyAttachments(remote && remote.attachments);
    const outAtts = await collectAttachments();
    const back = await syncCore.encryptWithKey({ __app: 'personal-workbench', kind: 'sync', v: 1, data: store.load(), attachments: outAtts.list }, key);
    setStatus('正在回传合并结果…');
    const post = await LanSync.httpPost({ url: qr.url + '/merge?token=' + encodeURIComponent(qr.token), body: JSON.stringify({ payload: back }) });
    if (!post || post.status !== 200) throw new Error('回传失败（' + (post && post.status) + '）');
    setStatus('同步完成 ✔ 数据已合并');
    toast('同步完成，数据已更新', 'ok', 3000);
    setTimeout(() => location.reload(), 900);
  } catch (e) { setStatus('同步失败：' + ((e && e.message) || e)); }
}

function markdownImportHTML() { return `<label class='btn pick-btn'>导入 .md 笔记<input type='file' id='mdFile' multiple accept='.md,.markdown,.txt,text/markdown,text/plain'></label>`; }

export function mount(root) {
  viewRoot = root;
  const canLan = !!(capPlugins().LanSync && capPlugins().LanSync.startServer);
  root.innerHTML = `
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>本机备份与恢复</div><span class='hint'>JSON · 与电脑版互通</span></div>
      <div class='hint mb8'>导出的是工作台全量 JSON（任务、笔记、生活模块、设置、资料库文件都在里面）。可以设置一个密码把整包加密（推荐）；不设密码就是明文 JSON，请勿随手发到群里。资料库文件会转成 base64 一起打包，单次合计约 24MB 以内，超出会提示并跳过。</div>
      <label class='field'><span>导出密码（可空）</span><input type='password' id='expPw' placeholder='留空 = 明文导出' autocomplete='new-password'></label>
      <div class='row wrap'>
        <button class='btn primary' id='expBtn'>导出全量 JSON</button>
      </div>
      <div class='hint mt12 mb8'>导入：可以选电脑版导出的 JSON，或本机/其他手机导出的备份。加密的备份会提示输入密码。</div>
      <div class='row wrap'>
        <button class='btn sm' id='impMergeBtn'>导入并合并</button>
        <button class='btn sm' id='impReplaceBtn'>导入并覆盖本机</button>
        <input type='file' id='impFile' accept='.json,application/json' hidden>
      </div>
      <div class='hint mt6'>「合并」只添加/更新，不删除本机内容；「覆盖」用备份完整替换。导入完成后页面会自动刷新。</div>
    </div>
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>笔记导入</div><span class='hint'>Markdown / txt</span></div>
      <div class='hint mb8'>把 .md / .txt 文件导入手机内置笔记库；Word（.docx）在「笔记」页导入，也在那里导出 Word / PDF。PDF / 图片等非笔记文件请到「资料库」添加。</div>
      <div class='row wrap'>${markdownImportHTML()}<a class='btn sm' href='#/files'>去资料库</a></div>
    </div>
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>设备互传</div><span class='hint'>同一 Wi-Fi · 不经过服务器</span></div>
      <ol class='sync-steps'>
        <li>两台设备连同一个 Wi-Fi（或电脑与手机在同一局域网），都打开本页面。</li>
        <li>一台点「生成同步二维码」，另一台点「扫码同步」，拍摄或选择对方的二维码图片。</li>
        <li>扫码后自动合并两边的新增 / 更新并回传，两台设备保持一致。</li>
      </ol>
      <div class='row wrap mt8'>
        <button class='btn primary' id='syncStartBtn'>生成同步二维码</button>
        <label class='btn pick-btn'>扫码同步<input type='file' id='syncScanFile' accept='image/*' capture='environment'></label>
        <button class='btn sm' id='syncStopBtn' hidden>停止等待</button>
      </div>
      ${canLan ? '' : '<div class="hint mt8" style="color:var(--amber)">当前是网页 / PWA 版：二维码设备互传需要 Android 安装包；网页版请用上面的「导出全量 JSON」→ 另一台设备「导入并合并 / 覆盖」来互传数据（资料库文件也会一起传）。</div>'}
      <div class='sync-qr' id='syncQr'></div>
      <div class='sync-url' id='syncUrl'></div>
      <div class='sync-status' id='syncStatus'></div>
      <div class='hint mt8'>互传数据在本地用一次性密钥加密。合并规则：按 id 合并两边条目、同一条取更新时间较新的；<b>删除操作不会传播</b>（要完全一致请用备份覆盖）。<b>资料库文件（PDF / Word / 图片等）会一起互传</b>（单次合计约 24MB 以内）；电脑端没有资料库，不保存文件本体。</div>
    </div>
  `;
  root.querySelector('#expBtn').addEventListener('click', doExport);
  root.querySelector('#impMergeBtn').addEventListener('click', () => { importMode = 'merge'; root.querySelector('#impFile').click(); });
  root.querySelector('#impReplaceBtn').addEventListener('click', () => { importMode = 'replace'; root.querySelector('#impFile').click(); });
  root.querySelector('#impFile').addEventListener('change', onImportFile);
  root.querySelector('#mdFile').addEventListener('change', importMarkdown);
  root.querySelector('#syncStartBtn').addEventListener('click', startSync);
  root.querySelector('#syncStopBtn').addEventListener('click', () => stopSync(false));
  root.querySelector('#syncScanFile').addEventListener('change', onScanFile);
}

window.addEventListener('hashchange', () => {
  if (location.hash.replace(/^#\//, '').split('?')[0] !== 'sync') stopSync(true);
});
