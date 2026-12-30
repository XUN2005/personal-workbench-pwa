import * as store from '../lib/store.js';
import { esc, uid, modal, toast, confirmBox, today, rerender, copyText, download } from '../lib/ui.js';

export const meta = { key: 'materials', title: '材料模板', sub: '公文模板 · 素材库 · 工作留痕（只在本机）' };

const KINDS = ['通知', '请示', '报告', '函', '会议纪要', '工作总结', '述职报告', '信息简报', '其他'];
const WL_KINDS = ['会议', '材料', '请示汇报', '接待', '其他'];

const BUILTINS = [
  { id: 'b-notice', builtin: true, name: '通知', kind: '通知', body: '关于【事项】的通知\n\n{{称谓}}：\n\n　　【写清背景、依据和要做什么，可分条：一、……；二、……；三、……】\n\n　　请于【时间】前将【材料 / 情况】报送【部门 / 联系人】。\n\n{{单位}}\n{{日期}}' },
  { id: 'b-request', builtin: true, name: '请示', kind: '请示', body: '关于【事项】的请示\n\n【主送机关】：\n\n　　【简述基本情况、依据和拟办意见。一事一请示，理由充分、要求明确。】\n\n　　妥否，请批示。\n\n{{单位}}\n{{日期}}\n（联系人：【姓名】　联系电话：【电话】）' },
  { id: 'b-report', builtin: true, name: '报告', kind: '报告', body: '关于【事项】的报告\n\n【主送机关】：\n\n　　【概述工作开展情况、主要做法、成效和存在问题，以及下一步打算。】\n\n　　特此报告。\n\n{{单位}}\n{{日期}}' },
  { id: 'b-letter', builtin: true, name: '函', kind: '函', body: '关于【事项】的函\n\n【对方单位】：\n\n　　【说明来函事由、商请事项或答复意见。】\n\n　　请予支持为盼。\n\n{{单位}}\n{{日期}}' },
  { id: 'b-minutes', builtin: true, name: '会议纪要', kind: '会议纪要', body: '【会议名称】会议纪要\n\n时间：{{日期}}\n地点：【地点】\n主持：【姓名】\n参加：【姓名 / 部门】\n\n　　会议听取了【事项】汇报，研究了【事项】，形成如下意见：\n\n议定事项（每行：事项 | 责任人 | 完成时限；可整段复制到「任务管理 → 台账 → 从会议纪要批量转交办」）：\n【事项一】 | 【责任人】 | 【完成时限】\n【事项二】 | 【责任人】 | 【完成时限】\n\n　　参会单位按分工抓好落实，【牵头部门】负责跟踪督办。\n\n{{单位}}\n{{日期}}' },
  { id: 'b-summary', builtin: true, name: '工作总结', kind: '工作总结', body: '【单位 / 部门】【年度 / 季度】工作总结\n\n一、总体情况\n【概述……】\n\n二、主要工作及成效\n1.【……】\n2.【……】\n\n三、存在的问题\n【……】\n\n四、下一步工作打算\n【……】\n\n{{单位}}\n{{日期}}' },
  { id: 'b-debrief', builtin: true, name: '述职报告', kind: '述职报告', body: '【职务】【年度】述职报告\n\n{{称谓}}：\n\n　　一年来，在【上级】的指导下，认真履职尽责，现将工作情况报告如下。\n\n一、加强学习，提高认识\n【……】\n二、履职尽责，完成重点工作\n【……】\n三、存在不足\n【……】\n四、下一步打算\n【……】\n\n述职人：【姓名】\n{{日期}}' },
  { id: 'b-news', builtin: true, name: '信息简报', kind: '信息简报', body: '【单位】工作简报\n第【】期\n\n【标题】\n【正文：时间、地点、参加人员、主要内容、成效，300~500 字。】\n\n（供稿：【部门 / 姓名】　编辑：【姓名】）\n{{日期}}' },
  { id: 'b-other', builtin: true, name: '通用材料框架', kind: '其他', body: '【标题】\n\n{{称谓}}：\n\n【开头：背景、依据、目的】\n\n【主体：分层分条写清做法、数据、事例】\n\n【结尾：下一步安排或表态】\n\n{{单位}}\n{{日期}}' }
];

let tab = 'templates';
let tplKind = '全部';
let tq = '';
let sq = '';
let viewRoot = null;

function allTemplates() { return BUILTINS.concat((store.load().templates || []).map(t => Object.assign({}, t, { custom: true }))); }
function findTpl(id) { return allTemplates().find(t => t.id === id); }
function varMap() {
  const st = store.settings();
  return { unit: st.materialUnit || '【单位名称】', call: st.materialCall || '各位同志', date: today() };
}
function renderTpl(body) {
  const v = varMap();
  return String(body || '').replace(/\{\{单位\}\}/g, v.unit).replace(/\{\{日期\}\}/g, v.date).replace(/\{\{称谓\}\}/g, v.call);
}
function htmlOf(title, text) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title></head><body style="font-family: FangSong, 仿宋, serif; font-size: 16pt; line-height: 1.8;"><div>' + esc(text).replace(/\n/g, '<br>') + '</div></body></html>';
}

async function copyRich(title, text) {
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([htmlOf(title, text)], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' })
      })]);
      toast('已复制为 Word 格式，可直接粘贴到 WPS / Word', 'ok');
      return;
    }
  } catch (e) { /* 退回复制纯文本 */ }
  const ok = await copyText(text);
  toast(ok ? '已复制纯文本（浏览器不支持富文本复制）' : '复制失败', ok ? 'ok' : 'warn');
}

function exportDoc(name, title, text) {
  download((name || '材料') + '.doc', htmlOf(title, text), 'application/msword;charset=utf-8');
  toast('已导出 .doc，可用 WPS / Word 打开', 'ok');
}

function editTemplate(id) {
  const t = id ? (store.load().templates || []).find(x => x.id === id) : null;
  modal({
    title: t ? '编辑模板' : '新建模板', okText: '保存', wide: true,
    body: `<label class='field'><span>模板名称</span><input type='text' data-f='name' value='${esc(t?.name || '')}'></label>
      <label class='field'><span>类型</span><select data-f='kind'>${KINDS.map(k => `<option ${((t && t.kind) || '其他') === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class='field'><span>正文（可用 {{单位}}、{{日期}}、{{称谓}} 占位，复制 / 导出时自动替换）</span><textarea rows='14' data-f='body'>${esc(t?.body || '')}</textarea></label>`,
    onOk(body) {
      const name = body.querySelector('[data-f=name]').value.trim();
      const kind = body.querySelector('[data-f=kind]').value;
      const tbody = body.querySelector('[data-f=body]').value;
      if (!name || !tbody.trim()) { toast('名称和正文都要填', 'warn'); return false; }
      store.update(d => {
        d.templates = d.templates || [];
        if (t) {
          const x = d.templates.find(y => y.id === id);
          if (x) Object.assign(x, { name, kind, body: tbody, updatedAt: today() });
        } else {
          d.templates.unshift({ id: uid(), name, kind, body: tbody, createdAt: today(), updatedAt: today() });
        }
      });
      toast('已保存', 'ok');
      return true;
    },
    done: () => { if (viewRoot) mount(viewRoot); }
  });
}

function previewTpl(tpl) {
  const text = renderTpl(tpl.body);
  modal({
    title: tpl.name + ' · 预览', wide: true, okText: '复制全文', cancelText: '关闭',
    body: `<div class='hint mb8'>占位已按上面的单位 / 日期 / 称谓替换；可以直接改文字再复制。</div>
      <textarea id='tplPreviewText' rows='16' style='width:100%;font-family:inherit;line-height:1.7'>${esc(text)}</textarea>`,
    onOk(body) {
      const tx = body.querySelector('#tplPreviewText').value;
      copyText(tx).then(ok => toast(ok ? '已复制全文' : '复制失败', ok ? 'ok' : 'warn'));
      return true;
    }
  });
}

function editSnippet(id) {
  const s = id ? (store.load().snippets || []).find(x => x.id === id) : null;
  const mobile = !!window.__WB_MOBILE__;
  const allTags = Array.from(new Set((store.load().snippets || []).flatMap(x => x.tags || []))).sort();
  const m = modal({
    title: s ? '编辑素材' : '新增素材', okText: '保存', wide: true,
    body: `<label class='field'><span>标题</span><input type='text' data-f='title' value='${esc(s?.title || '')}' placeholder='例：年度总结常用表述'></label>
      ${mobile
        ? `<div class='field'><span>标签（可不选；点一下选中）</span>
            <div class='tagpick' id='snipPick'>${allTags.length ? allTags.map(t => `<span class='tag ${(s?.tags || []).includes(t) ? 'blue' : ''}' data-stag='${esc(t)}' style='cursor:pointer'>${esc(t)}</span>`).join('') : '<span class="hint">还没有标签</span>'}</div>
            <input type='text' data-f='newtag' placeholder='新标签（可留空）'>
          </div>`
        : `<label class='field'><span>标签（用逗号分隔）</span><input type='text' data-f='tags' value='${esc((s?.tags || []).join('，'))}' placeholder='例：总结，数据，开头'></label>`}
      <label class='field'><span>内容</span><textarea rows='7' data-f='content'>${esc(s?.content || '')}</textarea></label>`,
    onOk(body) {
      const title = body.querySelector('[data-f=title]').value.trim();
      let tags;
      if (mobile) {
        tags = [...body.querySelectorAll('[data-stag].blue')].map(el => el.dataset.stag);
        const nt = (body.querySelector('[data-f=newtag]')?.value || '').trim();
        if (nt) nt.split(/[，,\s]+/).filter(Boolean).forEach(t => tags.push(t));
        tags = Array.from(new Set(tags.map(t => String(t).slice(0, 16)).filter(Boolean)));
      } else {
        tags = body.querySelector('[data-f=tags]').value.split(/[，,、\s]+/).map(x => x.trim()).filter(Boolean);
      }
      const content = body.querySelector('[data-f=content]').value;
      if (!title || !content.trim()) { toast('标题和内容都要填', 'warn'); return false; }
      store.update(d => {
        d.snippets = d.snippets || [];
        if (s) { const x = d.snippets.find(y => y.id === id); if (x) Object.assign(x, { title, tags, content, updatedAt: today() }); }
        else d.snippets.unshift({ id: uid(), title, tags, content, createdAt: today(), updatedAt: today() });
      });
      toast('已保存', 'ok');
      return true;
    },
    done: () => { if (viewRoot) mount(viewRoot); }
  });
  const pick = m.body.querySelector('#snipPick');
  if (pick) pick.addEventListener('click', e => {
    const el = e.target.closest('[data-stag]');
    if (el) el.classList.toggle('blue');
  });
}

function tplTabHTML() {
  const st = store.settings();
  const list = allTemplates().filter(t => tplKind === '全部' || t.kind === tplKind)
    .filter(t => !tq || ((t.name || '') + (t.body || '') + (t.kind || '')).toLowerCase().includes(tq.toLowerCase()));
  return `
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>回填信息</div><span class='hint'>复制 / 导出时自动替换 {{单位}}、{{日期}}、{{称谓}}</span></div>
      <div class='grid grid-3'>
        <label class='field'><span>单位名称</span><input type='text' id='matUnit' value='${esc(st.materialUnit || '')}' placeholder='例：XX 办公室'></label>
        <label class='field'><span>称谓 / 称呼</span><input type='text' id='matCall' value='${esc(st.materialCall || '各位同志')}' placeholder='例：各位同志'></label>
        <label class='field'><span>日期（自动取今天）</span><input type='text' value='${today()}' disabled></label>
      </div>
    </div>
    <div class='row-between mb12 wrap'>
      <div class='row wrap grow'>
        <input type='text' id='matTq' placeholder='搜索模板名 / 正文' value='${esc(tq)}' style='max-width:240px'>
        ${['全部'].concat(KINDS).map(k => `<span class='tag ${tplKind === k ? 'blue' : ''}' data-tplkind='${k}' style='cursor:pointer'>${k}</span>`).join('')}
      </div>
      <button class='btn primary' id='matAdd'>+ 新建模板</button>
    </div>
    ${list.length ? `<div class='grid grid-cards'>${list.map(t => `<div class='card'>
      <div class='row-between'><div class='card-title'>${esc(t.name)}</div><span class='tag ${t.custom ? 'green' : 'blue'}'>${t.custom ? '自定义' : '内置'} · ${esc(t.kind || '其他')}</span></div>
      <div class='hint mt8' style='white-space:pre-wrap;max-height:96px;overflow:hidden'>${esc(renderTpl(t.body).slice(0, 120))}</div>
      <div class='row mt12 wrap'>
        <button class='btn sm' data-tpl-act='preview' data-tpl-id='${esc(t.id)}'>预览</button>
        <button class='btn sm' data-tpl-act='copy' data-tpl-id='${esc(t.id)}'>复制全文</button>
        <button class='btn sm' data-tpl-act='word' data-tpl-id='${esc(t.id)}'>复制为 Word</button>
        <button class='btn sm' data-tpl-act='doc' data-tpl-id='${esc(t.id)}'>导出 .doc</button>
        ${t.custom ? `<button class='btn sm' data-tpl-act='edit' data-tpl-id='${esc(t.id)}'>编辑</button><button class='icon-btn danger' data-tpl-act='del' data-tpl-id='${esc(t.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button>` : ''}
      </div>
    </div>`).join('')}</div>` : `<div class='card'><div class='empty'>没有匹配的模板</div></div>`}
    <div class='hint mt12'>模板都存在本机；{{单位}}、{{日期}}、{{称谓}} 是占位符。「复制为 Word」会保留段落格式，直接粘贴到 WPS / Word 就能用。</div>`;
}

function snippetTabHTML() {
  const all = store.load().snippets || [];
  const q = sq.toLowerCase();
  const list = all.filter(s => !q || ((s.title || '') + (s.content || '') + (s.tags || []).join(' ')).toLowerCase().includes(q));
  return `
    <div class='row-between mb12 wrap'>
      <input type='text' id='matSq' placeholder='搜索标题 / 内容 / 标签' value='${esc(sq)}' style='max-width:260px'>
      <button class='btn primary' id='snipAdd'>+ 新增素材</button>
    </div>
    ${list.length ? `<div class='grid grid-2'>${list.map(s => `<div class='card'>
      <div class='row-between'><div class='card-title'>${esc(s.title)}</div><span class='row'>${(s.tags || []).map(t => `<span class='tag'>${esc(t)}</span>`).join('')}</span></div>
      <div class='hint mt8' style='white-space:pre-wrap'>${esc(s.content)}</div>
      <div class='row mt8'><button class='btn sm' data-snip-act='copy' data-snip-id='${esc(s.id)}'>复制内容</button><button class='btn sm' data-snip-act='edit' data-snip-id='${esc(s.id)}'>编辑</button><button class='icon-btn danger' data-snip-act='del' data-snip-id='${esc(s.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button></div>
    </div>`).join('')}</div>` : `<div class='card'><div class='empty'>${all.length ? '没有匹配的素材' : '还没有素材。把常用表述、口径、数据记在这里，写总结时直接复制。'}</div></div>`}`;
}

function worklogTabHTML() {
  const rows = (store.load().worklog || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return `
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>记一条工作留痕</div><span class='hint'>会进入周报 / 月报 / 年度总结</span></div>
      <div class='grid grid-4'>
        <label class='field'><span>日期</span><input type='date' id='wlDate' value='${today()}'></label>
        <label class='field'><span>类型</span><select id='wlKind'>${WL_KINDS.map(k => `<option>${k}</option>`).join('')}</select></label>
        <label class='field'><span>标题</span><input type='text' id='wlTitle' placeholder='例：参加 XX 工作推进会'></label>
        <label class='field'><span>备注（可选）</span><input type='text' id='wlNote' placeholder='会议要点 / 材料名称'></label>
      </div>
      <div class='row mt8'><button class='btn primary' id='wlAdd'>记一条</button></div>
    </div>
    ${rows.length ? `<div class='card'>${rows.map(w => `<div class='list-item'>
      <span class='tag ${w.kind === '会议' ? 'blue' : w.kind === '材料' ? 'green' : ''}'>${esc(w.kind || '其他')}</span>
      <div class='grow'><div>${esc(w.title || '')}</div><div class='hint'>${esc(w.date || '')}${w.note ? ' · ' + esc(w.note) : ''}</div></div>
      <button class='icon-btn danger' data-wl-del='${esc(w.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button>
    </div>`).join('')}</div>` : `<div class='card'><div class='empty'>还没有留痕。开完会、写完材料，顺手记一条，写总结时就不用回忆了。</div></div>`}`;
}

export function mount(root) {
  viewRoot = root;
  root.innerHTML = `
    <div class='tabbar'>
      <div class='tab ${tab === 'templates' ? 'on' : ''}' data-mtab='templates'>公文模板</div>
      <div class='tab ${tab === 'snippets' ? 'on' : ''}' data-mtab='snippets'>素材库（${(store.load().snippets || []).length}）</div>
      <div class='tab ${tab === 'worklog' ? 'on' : ''}' data-mtab='worklog'>工作留痕（${(store.load().worklog || []).length}）</div>
    </div>
    ${tab === 'templates' ? tplTabHTML() : tab === 'snippets' ? snippetTabHTML() : worklogTabHTML()}
  `;
  root.querySelectorAll('[data-mtab]').forEach(el => el.addEventListener('click', () => { tab = el.dataset.mtab; mount(root); }));
  if (tab === 'templates') wireTemplates(root);
  else if (tab === 'snippets') wireSnippets(root);
  else wireWorklog(root);
}

function wireTemplates(root) {
  const unit = root.querySelector('#matUnit');
  if (unit) unit.addEventListener('change', () => { store.setSetting('materialUnit', unit.value.trim()); toast('单位名称已保存', 'ok'); });
  const call = root.querySelector('#matCall');
  if (call) call.addEventListener('change', () => { store.setSetting('materialCall', call.value.trim() || '各位同志'); toast('称谓已保存', 'ok'); });
  const tqi = root.querySelector('#matTq');
  if (tqi) {
    tqi.addEventListener('input', () => { tq = tqi.value; const pos = tqi.selectionStart; rerender(() => mount(root)); const n = root.querySelector('#matTq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
    tqi.addEventListener('keydown', e => { if (e.key === 'Escape') { tq = ''; rerender(() => mount(root)); } });
  }
  root.querySelectorAll('[data-tplkind]').forEach(el => el.addEventListener('click', () => { tplKind = el.dataset.tplkind; rerender(() => mount(root)); }));
  const add = root.querySelector('#matAdd');
  if (add) add.addEventListener('click', () => editTemplate(null));
  root.querySelectorAll('[data-tpl-act]').forEach(b => b.addEventListener('click', async () => {
    const t = findTpl(b.dataset.tplId);
    if (!t) return;
    const act = b.dataset.tplAct;
    const text = renderTpl(t.body);
    if (act === 'preview') previewTpl(t);
    else if (act === 'copy') { const ok = await copyText(text); toast(ok ? '已复制全文' : '复制失败', ok ? 'ok' : 'warn'); }
    else if (act === 'word') copyRich(t.name, text);
    else if (act === 'doc') exportDoc(t.name, t.name, text);
    else if (act === 'edit') editTemplate(t.id);
    else if (act === 'del') {
      if (!t.custom) return;
      if (!(await confirmBox('删除模板', `删除「${t.name}」？`))) return;
      store.update(d => { d.templates = (d.templates || []).filter(x => x.id !== t.id); });
      toast('已删除'); mount(root);
    }
  }));
}

function wireSnippets(root) {
  const sqi = root.querySelector('#matSq');
  if (sqi) sqi.addEventListener('input', () => { sq = sqi.value; const pos = sqi.selectionStart; rerender(() => mount(root)); const n = root.querySelector('#matSq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
  const add = root.querySelector('#snipAdd');
  if (add) add.addEventListener('click', () => editSnippet(null));
  root.querySelectorAll('[data-snip-act]').forEach(b => b.addEventListener('click', async () => {
    const s = (store.load().snippets || []).find(x => x.id === b.dataset.snipId);
    if (!s) return;
    const act = b.dataset.snipAct;
    if (act === 'copy') { const ok = await copyText(s.content || ''); toast(ok ? '已复制素材内容' : '复制失败', ok ? 'ok' : 'warn'); }
    else if (act === 'edit') editSnippet(s.id);
    else if (act === 'del') {
      if (!(await confirmBox('删除素材', `删除「${s.title}」？`))) return;
      store.update(d => { d.snippets = (d.snippets || []).filter(x => x.id !== s.id); });
      toast('已删除'); mount(root);
    }
  }));
}

function wireWorklog(root) {
  const add = root.querySelector('#wlAdd');
  if (add) add.addEventListener('click', () => {
    const title = root.querySelector('#wlTitle').value.trim();
    if (!title) { toast('请填写标题', 'warn'); return; }
    store.update(d => {
      d.worklog = d.worklog || [];
      d.worklog.unshift({ id: uid(), date: root.querySelector('#wlDate').value || today(), kind: root.querySelector('#wlKind').value || '其他', title, note: root.querySelector('#wlNote').value.trim(), createdAt: new Date().toISOString() });
    });
    toast('已记录', 'ok');
    mount(root);
  });
  root.querySelector('#wlTitle')?.addEventListener('keydown', e => { if (e.key === 'Enter') add?.click(); });
  root.querySelectorAll('[data-wl-del]').forEach(b => b.addEventListener('click', async () => {
    if (!(await confirmBox('删除留痕', '确定删除这一条吗？'))) return;
    store.update(d => { d.worklog = (d.worklog || []).filter(x => x.id !== b.dataset.wlDel); });
    toast('已删除'); mount(root);
  }));
}
