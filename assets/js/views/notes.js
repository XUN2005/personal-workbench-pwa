import * as store from '../lib/store.js';
import { esc, uid, modal, toast, confirmBox } from '../lib/ui.js';
import { capPlugins, shareTextFile } from '../lib/sharefile.js';
import { noteToWordHtml, noteToPrintHtml } from '../lib/notefmt.js';
import { docxToMarkdown } from '../lib/docx.js';

export const meta = { key: 'notes', title: '笔记', sub: '' };

/* 手机笔记：固定存手机本地（notesDocs），点开即编辑、边打边自动保存（约 0.5 秒防抖）；
   支持导入 .md/.txt/.docx，导出 Word(.doc) / PDF（系统打印另存为 PDF）/ Markdown。 */
let openId = null;
let q = '';
let saveTimer = null;

const allDocs = () => (store.load().notesDocs || []).slice();
function findDoc(id) { return (store.load().notesDocs || []).find(n => n.id === id); }

function previewOf(n) {
  const s = String(n.content || '')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\[[ xX]\]\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '还没有内容';
  return s.length > 60 ? s.slice(0, 60) + '…' : s;
}

function timeText(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const p = n => String(n).padStart(2, '0');
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? p(d.getHours()) + ':' + p(d.getMinutes()) : (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

function clearTimer() { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } }

function uniqueName(base) {
  let name = base, i = 2;
  while (allDocs().some(n => n.name === name)) name = base + ' ' + i++;
  return name;
}

function safeFileName(name) {
  const s = String(name || '笔记').trim().replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  return s || '笔记';
}

/* 导出时如果正文第一行就是「# 同名标题」，去掉它，避免和导出文件里的标题重复 */
function exportBody(name, content) {
  const lines = String(content || '').split('\n');
  if (lines.length && /^#\s+\S/.test(lines[0].trim())) return lines.slice(1).join('\n').replace(/^\n+/, '');
  return content;
}

async function exportMd(name, content) {
  const fname = safeFileName(name) + '.md';
  const text = /^#\s/.test(content.trim()) ? content : '# ' + name + '\n\n' + content;
  const ok = await shareTextFile(fname, text, 'text/markdown;charset=utf-8');
  toast(ok ? '已导出 Markdown（.md）' : '导出失败', ok ? 'ok' : 'warn');
}

async function exportWord(name, content) {
  const html = noteToWordHtml(name, exportBody(name, content));
  const ok = await shareTextFile(safeFileName(name) + '.doc', html, 'application/msword;charset=utf-8');
  toast(ok ? 'Word 文档已生成（.doc，用 WPS / Word 打开）' : '导出失败', ok ? 'ok' : 'warn', 3000);
}

async function exportPdf(name, content) {
  const html = noteToPrintHtml(name, exportBody(name, content));
  const { DocExport } = capPlugins();
  if (DocExport && DocExport.printHtml) {
    try {
      await DocExport.printHtml({ html, name });
      toast('在打印界面选「另存为 PDF」即可保存', 'ok', 3600);
    } catch (e) { toast('导出 PDF 失败：' + ((e && e.message) || e), 'warn', 3600); }
    return;
  }
  /* 浏览器预览（没有原生打印）：新窗口打开打印 */
  const w = window.open('', '_blank');
  if (!w) { toast('请允许弹出窗口后重试', 'warn'); return; }
  w.document.open(); w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* 忽略 */ } }, 500);
  toast('已打开打印预览：在打印对话框里选「另存为 PDF」', 'ok', 3600);
}

async function onImportPick(e, root) {
  const arr = [...(e.target.files || [])];
  e.target.value = '';
  if (!arr.length) return;
  let okN = 0, failN = 0;
  for (const f of arr) {
    try {
      const fname = String(f.name || '导入的笔记');
      if (/\.doc$/i.test(fname)) { toast('旧版 .doc 不支持，请在 Word / WPS 里另存为 .docx 再导入', 'warn', 3600); failN++; continue; }
      let text = '';
      if (/\.docx$/i.test(fname) || /wordprocessingml/i.test(f.type || '')) {
        text = await docxToMarkdown(await f.arrayBuffer());
      } else {
        text = await f.text();
      }
      if (!String(text || '').trim()) { failN++; continue; }
      const base = fname.replace(/\.[^.]+$/, '') || '导入的笔记';
      const name = uniqueName(base);
      store.update(d => {
        d.notesDocs = d.notesDocs || [];
        d.notesDocs.unshift({ id: uid(), name, slot: 'work', content: text, updatedAt: Date.now() });
      });
      okN++;
    } catch (err) {
      console.warn('import note failed', err);
      toast('导入失败：' + ((err && err.message) || err), 'warn', 3600);
      failN++;
    }
  }
  if (okN) toast('已导入 ' + okN + ' 篇笔记' + (failN ? '（' + failN + ' 个失败）' : ''), 'ok');
  else if (!failN) toast('没有可导入的内容', 'warn');
  renderList(root);
}

function renderList(root) {
  clearTimer();
  const all = allDocs().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const kw = q.trim().toLowerCase();
  const list = all.filter(n => !kw || ((n.name || '') + (n.content || '')).toLowerCase().includes(kw));
  root.innerHTML = `
    <div class="m-notes-search">
      <input type="text" id="mNoteSearch" placeholder="搜索笔记" value="${esc(q)}">
      <button type="button" class="btn sm" id="mNoteImport">导入</button>
      <button type="button" class="btn primary" id="mNoteNew">＋ 新建</button>
    </div>
    <input type="file" id="mNoteImportFile" multiple hidden accept=".md,.markdown,.txt,.docx,text/markdown,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document">
    <div class="hint mb8">导入支持 .docx / .md / .txt；导出在笔记里（Word / PDF / Markdown）</div>
    ${list.length ? `<div class="m-note-list">${list.map(n => `
      <button type="button" class="m-note-item" data-note="${esc(n.id)}">
        <div class="m-note-top"><span class="m-note-name">${esc(n.name || '未命名笔记')}</span><span class="m-note-date">${n.updatedAt ? timeText(n.updatedAt) : ''}</span></div>
        <div class="m-note-preview">${esc(previewOf(n))}</div>
      </button>`).join('')}</div>` : `<div class="card"><div class="empty">${kw ? '没有匹配的笔记' : '还没有笔记，点「新建」写一篇'}</div></div>`}
    <div class="hint" style="text-align:center;margin-top:16px">笔记存在手机本地，备份时一起导出</div>
  `;
  const search = root.querySelector('#mNoteSearch');
  search.addEventListener('input', () => {
    q = search.value;
    renderList(root);
    const el = root.querySelector('#mNoteSearch');
    if (el) { el.focus(); el.setSelectionRange(q.length, q.length); }
  });
  root.querySelector('#mNoteNew').addEventListener('click', () => {
    const name = uniqueName('新笔记');
    const id = uid();
    store.update(d => {
      d.notesDocs = d.notesDocs || [];
      d.notesDocs.unshift({ id, name, slot: 'work', content: '', updatedAt: Date.now() });
    });
    openId = id;
    renderEditor(root, true);
  });
  const impBtn = root.querySelector('#mNoteImport');
  const impFile = root.querySelector('#mNoteImportFile');
  if (impBtn && impFile) {
    impBtn.addEventListener('click', () => impFile.click());
    impFile.addEventListener('change', e => onImportPick(e, root));
  }
  root.querySelectorAll('[data-note]').forEach(b => b.addEventListener('click', () => {
    openId = b.dataset.note;
    if (!findDoc(openId)) { openId = null; renderList(root); return; }
    renderEditor(root, false);
  }));
}

function renderEditor(root, focusBody) {
  clearTimer();
  const n = findDoc(openId);
  if (!n) { openId = null; return renderList(root); }
  root.innerHTML = `
    <div class="m-editor">
      <div class="m-editor-bar">
        <button type="button" class="btn-ghost sm" id="mNoteBack">‹ 返回</button>
        <span class="hint m-save-state" id="mNoteState">已自动保存</span>
        <span class="row" style="gap:4px">
          <button type="button" class="btn-ghost sm" id="mNoteExport">导出</button>
          <button type="button" class="btn-ghost sm danger" id="mNoteDel">删除</button>
        </span>
      </div>
      <input type="text" class="m-note-title" id="mNoteTitle" value="${esc(n.name || '')}" placeholder="标题" autocomplete="off">
      <div class="m-editor-tools">
        <button type="button" class="btn sm" data-ins="- [ ] ">☑ 待办</button>
      </div>
      <textarea id="mNoteBody" class="m-note-body" placeholder="开始写……">${esc(n.content || '')}</textarea>
    </div>
  `;
  const titleEl = root.querySelector('#mNoteTitle');
  const bodyEl = root.querySelector('#mNoteBody');
  const stateEl = root.querySelector('#mNoteState');
  const save = () => {
    saveTimer = null;
    const name = titleEl.value.trim() || '未命名笔记';
    try {
      store.update(d => {
        d.notesDocs = d.notesDocs || [];
        const x = d.notesDocs.find(y => y.id === openId);
        if (x) { x.name = name; x.content = bodyEl.value; x.updatedAt = Date.now(); }
      });
      stateEl.textContent = '已自动保存 ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { stateEl.textContent = '保存失败，请检查存储空间'; }
  };
  const schedule = () => { stateEl.textContent = '正在保存…'; clearTimer(); saveTimer = setTimeout(save, 500); };
  titleEl.addEventListener('input', schedule);
  bodyEl.addEventListener('input', schedule);

  root.querySelectorAll('[data-ins]').forEach(b => b.addEventListener('click', () => {
    const prefix = b.dataset.ins;
    const s = bodyEl.selectionStart == null ? bodyEl.value.length : bodyEl.selectionStart;
    const lineStart = bodyEl.value.lastIndexOf('\n', s - 1) + 1;
    const atLineStart = bodyEl.value.slice(lineStart, s).trim() === '';
    bodyEl.setRangeText((atLineStart ? '' : '\n') + prefix, s, bodyEl.selectionEnd == null ? s : bodyEl.selectionEnd, 'end');
    bodyEl.focus();
    bodyEl.dispatchEvent(new Event('input'));
  }));

  root.querySelector('#mNoteBack').addEventListener('click', () => {
    if (saveTimer) { clearTimer(); save(); } else save();
    openId = null;
    renderList(root);
  });

  root.querySelector('#mNoteExport').addEventListener('click', () => {
    if (saveTimer) { clearTimer(); save(); }
    const name = titleEl.value.trim() || '未命名笔记';
    const content = bodyEl.value;
    const m = modal({
      title: '导出笔记', okText: '关闭', cancelText: '返回',
      body: `<div class="m-list">
        <button type="button" class="m-list-row" data-exp="word"><span>Word 文档（.doc）</span><span class="m-arrow">›</span></button>
        <button type="button" class="m-list-row" data-exp="pdf"><span>PDF（系统打印 → 另存为 PDF）</span><span class="m-arrow">›</span></button>
        <button type="button" class="m-list-row" data-exp="md"><span>Markdown（.md）</span><span class="m-arrow">›</span></button>
      </div>`,
      onOk() { return true; }
    });
    m.body.querySelectorAll('[data-exp]').forEach(b => b.addEventListener('click', async () => {
      const kind = b.dataset.exp;
      m.close();
      if (kind === 'word') await exportWord(name, content);
      else if (kind === 'pdf') await exportPdf(name, content);
      else await exportMd(name, content);
    }));
  });

  root.querySelector('#mNoteDel').addEventListener('click', async () => {
    if (!(await confirmBox('删除笔记', '删除「' + (titleEl.value.trim() || '未命名笔记') + '」？删除后无法恢复。', '删除'))) return;
    clearTimer();
    const id = openId;
    store.update(d => { d.notesDocs = (d.notesDocs || []).filter(x => x.id !== id); });
    openId = null;
    toast('已删除');
    renderList(root);
  });

  if (focusBody) bodyEl.focus();
}

export function mount(root) {
  openId = null;
  window.__wbMobileBack = () => {
    if (openId) { openId = null; renderList(root); return true; }
    return false;
  };
  renderList(root);
}
