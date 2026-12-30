import * as store from '../lib/store.js';
import * as att from '../lib/attachments.js';
import { esc, modal, toast, confirmBox } from '../lib/ui.js';
import { openStoredFile } from '../lib/fileopen.js';

export const meta = { key: 'files', title: '资料库', sub: 'PDF / Word / Excel / 图片 · 只存在本机' };

const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,image/*';
const capPlugins = () => (window.Capacitor && window.Capacitor.Plugins) || {};
const files = () => store.load().files || [];

function iconOf(f) {
  const t = String(f.type || '');
  const n = String(f.name || '').toLowerCase();
  if (t.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/.test(n)) return '🖼️';
  if (/pdf/.test(t) || n.endsWith('.pdf')) return '📕';
  if (/\.(docx?|wps)$/.test(n)) return '📄';
  if (/\.(xlsx?|csv)$/.test(n)) return '📊';
  if (/\.(pptx?)$/.test(n)) return '📽️';
  return '📎';
}
function fmtSize(n) { const b = Number(n) || 0; if (b < 1024) return b + ' B'; if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB'; return (b / 1024 / 1024).toFixed(1) + ' MB'; }
function fmtDate(v) { try { return new Date(v).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }

export function mount(root) {
  const list = files().slice().sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
  root.innerHTML = `
    <label class='file-add' for='fileInput'>
      <span style='font-size:26px'>＋</span>
      <span><b>添加资料</b></span>
      <span class='hint'>PDF / Word / Excel / PPT / 图片 / 文本，可多选；只保存在本机</span>
      <input type='file' id='fileInput' multiple accept='${ACCEPT}'>
    </label>
    <div class='hint mt8 mb12'>文件本体存在本机 IndexedDB（不占 5MB 的本地存储）。<b>资料库文件会随「数据与互传」的备份导出与扫码互传一起传</b>（单次合计约 24MB 以内）。图片可在本机预览，PDF / Office 文件点打开后会调起系统分享，选择 WPS 或其他应用打开。</div>
    <div class='row wrap mb12'><a class='btn sm' href='#/sync'>去「数据与互传」</a></div>
    ${list.length ? `<div class='files-list'>${list.map(f => `<div class='list-item'>
      <span class='file-icon'>${iconOf(f)}</span>
      <div class='grow'><div class='file-name' title='${esc(f.name)}'>${esc(f.name)}</div><div class='file-meta'>${fmtSize(f.size)} · ${fmtDate(f.addedAt)}</div></div>
      <span class='actions'><button class='btn sm' data-file-open='${esc(f.id)}'>打开</button><button class='icon-btn danger' data-file-del='${esc(f.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button></span>
    </div>`).join('')}</div>` : `<div class='card'><div class='empty'>还没有资料。点上面的「添加资料」把 PDF、Word、图片等存进来。</div></div>`}
  `;
  const input = root.querySelector('#fileInput');
  input.addEventListener('change', async e => {
    const arr = [...(e.target.files || [])];
    if (!arr.length) return;
    let n = 0;
    for (const f of arr) {
      try {
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        await att.put(id, f);
        store.update(d => { d.files = d.files || []; d.files.unshift({ id, name: f.name, type: f.type || '', size: f.size, addedAt: new Date().toISOString() }); });
        n++;
      } catch (err) { toast('保存失败：' + ((err && err.message) || err), 'warn'); }
    }
    toast('已添加 ' + n + ' 个文件', 'ok');
    mount(root);
  });
  root.querySelectorAll('[data-file-open]').forEach(b => b.addEventListener('click', () => {
    const f = files().find(x => x.id === b.dataset.fileOpen);
    if (f) openStoredFile(f.id);
  }));
  root.querySelectorAll('[data-file-del]').forEach(b => b.addEventListener('click', async () => {
    const f = files().find(x => x.id === b.dataset.fileDel);
    if (!f) return;
    if (!(await confirmBox('删除资料', `删除「${f.name}」？文件内容也会从本机删除。`))) return;
    try { await att.del(f.id); } catch (e) { /* 忽略 */ }
    store.update(d => { d.files = (d.files || []).filter(x => x.id !== f.id); });
    toast('已删除');
    mount(root);
  }));
}