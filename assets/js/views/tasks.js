import * as store from '../lib/store.js';
import * as M from '../lib/model.js';
import { esc, uid, modal, toast, confirmBox, today, dateAdd, relDate, copyText, rerender } from '../lib/ui.js';
import * as fsa from '../lib/fsa.js';
import { openStoredFile } from '../lib/fileopen.js';
import { parseQuickAdd } from '../lib/quickparse.js';

const isMobile = () => !!window.__WB_MOBILE__;

export const meta = { key: 'tasks', title: '任务管理', sub: '项目 · 模块负责人 · 日历回看' };

let tab = 'today';
let cal = null;
let selDate = today();
let prjFilter = '';          // 只看某个项目（空 = 全部）
let onlyOver = false;        // 今日列表只看逾期
let ledgerFilter = 'open';   // 交办台账：open / todo / doing / overdue / week / done / all
let noteTodosCache = [];     // 笔记里未勾选的 - [ ]（账页转任务用）

function moduleRowHTML(name, owner) {
  return `<div class="m-row" data-modrow>
    <input type="text" data-modname value="${esc(name || '')}" placeholder="模块名">
    <input type="text" data-modowner value="${esc(owner || '')}" placeholder="负责人（选填）">
    <button type="button" class="icon-btn danger" data-moddel title="删除这个模块"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
  </div>`;
}

function wireModuleRows(body) {
  const box = body.querySelector('[data-modrows]');
  const addBtn = body.querySelector('[data-modadd]');
  if (!box || !addBtn) return;
  addBtn.addEventListener('click', () => {
    box.insertAdjacentHTML('beforeend', moduleRowHTML('', ''));
    const rows = box.querySelectorAll('[data-modrow]');
    const last = rows[rows.length - 1];
    if (last) last.querySelector('[data-modname]').focus();
  });
  box.addEventListener('click', e => {
    const d = e.target.closest('[data-moddel]');
    if (!d) return;
    const r = d.closest('[data-modrow]');
    if (r) r.remove();
  });
}

function mobileMeetRowHTML(item) {
  const it = item || {};
  return `<div class="m-card" data-mrow>
    <label class="field"><span>事项</span><input type="text" data-mtitle value="${esc(it.title || '')}" placeholder="要办什么事"></label>
    <div class="grid grid-2">
      <label class="field"><span>交给谁（可不填）</span><input type="text" data-massigner value="${esc(it.assigner || '')}" placeholder="姓名或科室"></label>
      <label class="field"><span>截止日（可不填）</span><input type="date" data-mdue value="${esc(it.due || '')}"></label>
    </div>
    <div class="row wrap" style="gap:6px">
      <button type="button" class="btn-ghost sm" data-qdue="today">今天</button>
      <button type="button" class="btn-ghost sm" data-qdue="tomorrow">明天</button>
      <button type="button" class="btn-ghost sm" data-qdue="nextmon">下周一</button>
      <button type="button" class="btn-ghost sm danger" data-mrowdel>删除这条</button>
    </div>
  </div>`;
}

function mobileBatchCardHTML() {
  return `<div class="card mb12">
    <div class="card-head"><div class="card-title">批量添加交办事项</div><span class="hint">一行一件，不用打符号</span></div>
    <div id="meetRows"></div>
    <div class="row wrap mt8" style="gap:6px">
      <button type="button" class="btn sm" id="meetAddRow">＋ 再加一条</button>
      <button type="button" class="btn sm" id="meetPasteBtn">粘贴文字自动拆行</button>
    </div>
    <div class="row mt8 wrap"><button type="button" class="btn primary sm" id="meetToTasks">保存为交办事项</button><span class="hint">会放进「收件箱」</span></div>
  </div>`;
}

function wireMobileMeet(root) {
  const box = root.querySelector('#meetRows');
  if (!box) return;
  const addRow = item => { box.insertAdjacentHTML('beforeend', mobileMeetRowHTML(item || {})); };
  addRow();
  const addBtn = root.querySelector('#meetAddRow');
  if (addBtn) addBtn.addEventListener('click', () => {
    addRow();
    const rows = box.querySelectorAll('[data-mrow]');
    const last = rows[rows.length - 1];
    if (last) last.querySelector('[data-mtitle]').focus();
  });
  box.addEventListener('click', e => {
    const q = e.target.closest('[data-qdue]');
    if (q) {
      const row = q.closest('[data-mrow]');
      if (!row) return;
      const t = today();
      let v = t;
      if (q.dataset.qdue === 'tomorrow') v = dateAdd(1);
      else if (q.dataset.qdue === 'nextmon') {
        const wd = new Date(t + 'T00:00:00').getDay();
        const w = wd === 0 ? 7 : wd;
        v = dateAdd(((1 - w + 7) % 7) || 7);
      }
      row.querySelector('[data-mdue]').value = v;
      return;
    }
    const del = e.target.closest('[data-mrowdel]');
    if (!del) return;
    const row = del.closest('[data-mrow]');
    if (!row) return;
    if (box.querySelectorAll('[data-mrow]').length <= 1) row.querySelectorAll('input').forEach(i => { i.value = ''; });
    else row.remove();
  });
  const pasteBtn = root.querySelector('#meetPasteBtn');
  if (pasteBtn) pasteBtn.addEventListener('click', () => {
    modal({
      title: '粘贴文字，自动拆成一件一件', okText: '拆成卡片', cancelText: '取消',
      body: `<div class="hint mb8">把会议纪要或笔记粘进来，一行会变成一条事项，不用加分隔符；责任人、截止日拆完再点选。</div><textarea rows="9" id="meetPasteText"></textarea>`,
      onOk(b) {
        const text = String(b.querySelector('#meetPasteText').value || '');
        const lines = text.split(/\r?\n/).map(s => s.replace(/^\s*(?:[-*+•·]|\d+[.、）)]|（[一二三四五六七八九十]+）|[一二三四五六七八九十]+、)\s*/, '').replace(/^\s*\[[ xX]?\]\s*/, '').trim()).filter(Boolean);
        if (!lines.length) { toast('没有可拆的内容', 'warn'); return false; }
        const cur = [...box.querySelectorAll('[data-mrow]')];
        if (cur.length === 1 && !cur[0].querySelector('[data-mtitle]').value.trim() && !cur[0].querySelector('[data-massigner]').value.trim() && !cur[0].querySelector('[data-mdue]').value) cur[0].remove();
        let n = 0;
        for (const line of lines) { addRow({ title: line }); n++; }
        toast('已拆成 ' + n + ' 条，可在卡片里补责任人 / 截止日', 'ok');
        return true;
      }
    });
  });
  const saveBtn = root.querySelector('#meetToTasks');
  if (saveBtn) saveBtn.addEventListener('click', () => {
    const rows = [...box.querySelectorAll('[data-mrow]')];
    const items = rows.map(r => ({
      title: (r.querySelector('[data-mtitle]').value || '').trim(),
      assigner: (r.querySelector('[data-massigner]').value || '').trim(),
      due: r.querySelector('[data-mdue]').value || ''
    })).filter(x => x.title);
    if (!items.length) { toast('先填一件要办的事项', 'warn'); return; }
    let made = 0;
    for (const it of items) if (createFromLine(it.title, { source: 'meeting', assigner: it.assigner, due: it.due, plain: true })) made++;
    toast('已生成 ' + made + ' 条交办事项（收件箱）', 'ok');
    mount(root);
  });
}

function projectForm(p) {
  p = p || {};
  const mods = (p.modules || []).map(m => `${m.name} | ${m.owner || ''}`).join('\n');
  return `
    <label class="field"><span>项目名称</span><input type="text" data-f="name" value="${esc(p.name || '')}" placeholder="例：2 号线改造"></label>
    <div class="grid grid-2">
      <label class="field"><span>总负责人</span><input type="text" data-f="owner" value="${esc(p.owner || '')}"></label>
      <label class="field"><span>计划完成日</span><input type="date" data-f="due" value="${esc(p.due || '')}"></label>
    </div>
    <label class="field"><span>项目说明</span><textarea rows="2" data-f="desc">${esc(p.desc || '')}</textarea></label>
    ${isMobile() ? `<div class="field"><span>模块与对接负责人（可不填）</span>
      <div data-modrows>${(p.modules || []).map(m => moduleRowHTML(m.name, m.owner)).join('')}</div>
      <button type="button" class="btn sm mt6" data-modadd>＋ 加一个模块</button>
    </div>` : `<label class="field"><span>模块与对接负责人（每行一个，格式：模块名 | 负责人）</span>
      <textarea rows="4" data-f="modules" placeholder="需求分析 | 成员甲&#10;方案设计 | 成员乙&#10;开发实现 | 成员丙">${esc(mods)}</textarea></label>`}
  `;
}

function editProject(id, done) {
  const p = store.load().projects.find(x => x.id === id);
  const m = modal({
    title: p ? '编辑项目' : '新建项目',
    body: projectForm(p),
    okText: '保存',
    done,
    onOk(body) {
      const g = f => body.querySelector('[data-f="' + f + '"]').value;
      if (!g('name').trim()) { toast('请填写项目名称', 'warn'); return false; }
      const modules = isMobile()
        ? [...body.querySelectorAll('[data-modrow]')].map(r => ({ name: r.querySelector('[data-modname]').value.trim(), owner: r.querySelector('[data-modowner]').value.trim() })).filter(x => x.name).map(x => ({ id: uid(), name: x.name, owner: x.owner }))
        : g('modules').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
          const [name, owner] = l.split('|').map(s => (s || '').trim());
          return { id: uid(), name: name || l, owner: owner || '' };
        });
      const keepOld = p ? (p.modules || []).filter(m => modules.some(n => n.name === m.name)) : [];
      const finalMods = modules.map(m => keepOld.find(k => k.name === m.name) || m);
      store.update(d => {
        const target = p ? d.projects.find(x => x.id === id) : null;
        if (target) {
          Object.assign(target, { name: g('name').trim(), owner: g('owner').trim(), due: g('due'), desc: g('desc').trim(), modules: finalMods });
          // 模块改名（会换新 id）或删掉后，任务上的 moduleId 成了悬空引用：清掉，按「未指定模块」显示
          const alive = new Set(finalMods.map(m => m.id));
          (target.tasks || []).forEach(tk => { if (tk.moduleId && !alive.has(tk.moduleId)) tk.moduleId = ''; });
        } else {
          d.projects.unshift({ id: uid(), name: g('name').trim(), owner: g('owner').trim(), due: g('due'), desc: g('desc').trim(), modules: finalMods, tasks: [], createdAt: today() });
        }
      });
      toast('已保存', 'ok');
      return true;
    }
  });
  if (isMobile()) wireModuleRows(m.body);
}

function syncRepeatExtras(body) {
  const sel = body.querySelector('[data-f="repeat"]');
  if (!sel) return;
  body.querySelectorAll('.rep-extra').forEach(el => { el.hidden = el.dataset.rep !== sel.value; });
}

function taskForm(projectId, t) {
  const p = store.load().projects.find(x => x.id === projectId);
  t = t || {};
  const rep = t.repeat || 'none';
  const rDays = Array.isArray(t.repeatDays) ? t.repeatDays.map(Number) : [];
  const wdNames = ['一', '二', '三', '四', '五', '六', '日'];
  return `
    <input type="hidden" data-f="projectId" value="${projectId}">
    <label class="field"><span>任务内容</span><input type="text" data-f="title" value="${esc(t.title || '')}"></label>
    ${isMobile() ? `<label class="field"><span>截止日</span><input type="date" data-f="due" value="${esc(t.due || '')}"></label>` : `<div class="grid grid-2">
      <label class="field"><span>所属模块</span>
        <select data-f="moduleId">
          <option value="">未指定</option>
          ${(p.modules || []).map(m => `<option value="${m.id}" ${m.id === t.moduleId ? 'selected' : ''}>${esc(m.name)}（${esc(m.owner || '未指定')}）</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>截止日</span><input type="date" data-f="due" value="${esc(t.due || '')}"></label>
    </div>`}
    <div class="grid grid-2">
      <label class="field"><span>重复</span>
        <select data-f="repeat">
          <option value="none" ${rep === 'none' ? 'selected' : ''}>不重复</option>
          <option value="daily" ${rep === 'daily' ? 'selected' : ''}>每日任务</option>
          <option value="weekday" ${rep === 'weekday' ? 'selected' : ''}>每个工作日</option>
          <option value="weekly" ${rep === 'weekly' ? 'selected' : ''}>每周任务</option>
          <option value="monthly" ${rep === 'monthly' ? 'selected' : ''}>每月某日</option>
          <option value="everyN" ${rep === 'everyN' ? 'selected' : ''}>每 N 天</option>
          <option value="days" ${rep === 'days' ? 'selected' : ''}>自定义周几</option>
        </select>
      </label>
      <label class="field"><span>优先级</span>
        <select data-f="priority">
          <option value="normal">普通</option>
          <option value="high" ${t.priority === 'high' ? 'selected' : ''}>高</option>
        </select>
      </label>
    </div>
    <div class="grid grid-2">
      <label class="field"><span>来源</span>
        <select data-f="source">
          ${Object.keys(M.TASK_SOURCES).map(k => `<option value="${k}" ${(t.source || 'self') === k ? 'selected' : ''}>${M.TASK_SOURCES[k]}</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>交办人 / 责任科室</span><input type="text" data-f="assigner" value="${esc(t.assigner || '')}" placeholder="例：张主任 / 办公室"></label>
    </div>
    ${isMobile() ? (() => {
      const fl = store.load().files || [];
      return `<label class="field"><span>关联资料库文件（可选）</span>
        <select data-f="filePick">
          <option value="">不关联</option>
          ${fl.map(f => `<option value="${esc(f.id)}" ${t.fileId === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
        </select>
        ${fl.length ? '' : '<div class="hint mt6">资料库还没有文件；可以先去 更多 → 资料库 添加，或保存后再来关联</div>'}
      </label>`;
    })() : `<label class="field"><span>关联本地文件（Word / Excel / PDF，可选；桌面版可点开）</span>
      <div class="row">
        <input class="grow" type="text" data-f="filePath" value="${esc(t.filePath || '')}" placeholder="例：D:/工作/材料/总结.docx（也可以粘贴路径）">
        <button type="button" class="btn sm" id="taskPickFile">选择文件…</button>
      </div>
    </label>`}
    <label class="field"><span>办理结果（已办结时填写）</span><textarea rows="2" data-f="result">${esc(t.result || '')}</textarea></label>
    <div class="rep-extra" data-rep="monthly" ${rep === 'monthly' ? '' : 'hidden'}>
      <label class="field"><span>每月几号（遇到小月自动取当月最后一天）</span>
        <input type="number" min="1" max="31" data-f="repeatDay" value="${esc(t.repeatDay || (t.due ? Number(t.due.slice(8, 10)) : 1))}"></label>
    </div>
    <div class="rep-extra" data-rep="everyN" ${rep === 'everyN' ? '' : 'hidden'}>
      <label class="field"><span>每隔几天（从截止日算起）</span>
        <input type="number" min="1" max="365" data-f="repeatN" value="${esc(t.repeatN || 3)}"></label>
    </div>
    <div class="rep-extra" data-rep="days" ${rep === 'days' ? '' : 'hidden'}>
      <div class="field"><span>每周哪几天</span><div class="row wrap" style="gap:10px">
        ${wdNames.map((n, i) => `<label class="row" style="gap:4px;font-size:12.5px"><input type="checkbox" data-f="repeatDays" value="${i + 1}" ${rDays.includes(i + 1) ? 'checked' : ''} style="width:auto"> 周${n}</label>`).join('')}
      </div></div>
    </div>
    ${!t.id ? '<div class="hint">留空截止日会进入「待安排」清单；选了重复则必须有一个起算日（自动填今天）</div>' : ''}
  `;
}

function editTask(projectId, taskId, defaultDue, done) {
  const p = store.load().projects.find(x => x.id === projectId);
  if (!p) { toast('项目已不存在，刷新一下再试', 'warn'); return; }
  const t = taskId ? (p.tasks || []).find(x => x.id === taskId) : { due: defaultDue || '' };
  if (!t) { toast('任务已不存在，刷新一下再试', 'warn'); return; }
  const m = modal({
    title: taskId ? '编辑任务' : (isMobile() ? '新建任务' : '新增任务 · ' + p.name),
    body: taskForm(projectId, t),
    okText: '保存',
    done,
    onOk(body) {
      const g = f => { const el = body.querySelector('[data-f="' + f + '"]'); return el ? el.value.trim() : ''; };
      if (!g('title')) { toast('请填写任务内容', 'warn'); return false; }
      const repeat = g('repeat') || 'none';
      let repeatDay = null, repeatN = null, repeatDays = [];
      if (repeat === 'monthly') repeatDay = Math.min(31, Math.max(1, parseInt(g('repeatDay'), 10) || 1));
      if (repeat === 'everyN') repeatN = Math.min(999, Math.max(1, parseInt(g('repeatN'), 10) || 1));
      if (repeat === 'days') {
        repeatDays = [...body.querySelectorAll('[data-f="repeatDays"]:checked')].map(el => Number(el.value));
        if (!repeatDays.length) { toast('自定义周几至少要选一天', 'warn'); return false; }
      }
      let due = g('due');
      if (repeat !== 'none' && !due) due = today();     // 重复任务必须有起算日，否则永远不出现
      if (repeat === 'monthly' && !repeatDay) repeatDay = Number(due.slice(8, 10)) || 1;
      let fileId = t.fileId || '';
      let filePath = g('filePath');
      if (isMobile()) {
        const sel = body.querySelector('[data-f="filePick"]');
        fileId = sel ? sel.value : '';
        const fm = (store.load().files || []).find(x => x.id === fileId);
        filePath = fm ? fm.name : '';
      }
      store.update(d => {
        const prj = d.projects.find(x => x.id === projectId);
        // 弹窗开着时项目可能在别的标签页被删掉
        if (!prj) return;
        prj.tasks = prj.tasks || [];
        const target = taskId ? prj.tasks.find(x => x.id === taskId) : null;
        const patch = { title: g('title'), moduleId: isMobile() ? (t.moduleId || '') : g('moduleId'), due, repeat, priority: g('priority'), repeatDay, repeatN, repeatDays, source: g('source') || 'self', assigner: g('assigner'), filePath, fileId, result: g('result') };
        if (target) {
          const oldRepeat = target.repeat || 'none';
          Object.assign(target, patch);
          // 换了重复方式，另一套状态字段就失效了：不重复看 done，重复看 lastDone。
          // 只清对不上的那个，history 保留（热力图和周报都靠它）
          if (oldRepeat !== repeat) {
            if (repeat === 'none') target.lastDone = null;
            else { target.done = false; target.doneAt = null; }
          }
        } else {
          prj.tasks.push({
            id: uid(), ...patch, doing: false, done: false, doneAt: null, lastDone: null, history: [],
            createdAt: today()      // 给周报统计「本周新增」用
          });
        }
      });
      toast('已保存', 'ok');
      return true;
    }
  });
  const repSel = m.body.querySelector('[data-f="repeat"]');
  if (repSel) {
    syncRepeatExtras(m.body);
    repSel.addEventListener('change', () => syncRepeatExtras(m.body));
  }
  const pickFileBtn = m.body.querySelector('#taskPickFile');
  if (pickFileBtn) pickFileBtn.addEventListener('click', async () => {
    if (!(window.workbenchDesktop && window.workbenchDesktop.pickFile)) { toast('浏览器版不能弹出文件选择，请手动粘贴文件路径', 'warn'); return; }
    try {
      const p = await window.workbenchDesktop.pickFile();
      if (p) m.body.querySelector('[data-f="filePath"]').value = p;
    } catch { toast('选择文件失败', 'warn'); }
  });
}

/* forDate：日历视图传入那一天，勾选态与逾期判定都按那天算；opts.ledger = 台账视图显示来源/状态/结果 */
function taskRow(x, showPrj = true, forDate = '', opts = {}) {
  const t = x.task;
  const date = forDate || today();
  const done = M.isDone(t, date);
  const repText = M.repeatLabel(t);
  const rep = repText ? ' · ' + repText : '';
  const overNow = (t.repeat || 'none') === 'none' && t.due && t.due < date && !done;
  const overDays = overNow ? Math.max(1, Math.round((Date.parse(date + 'T00:00:00') - Date.parse(t.due + 'T00:00:00')) / 86400000)) : 0;
  const status = M.taskStatus(t);
  const stTag = status === 'done' ? '<span class="tag green">已办结</span> ' : status === 'doing' ? '<span class="tag blue">在办</span> ' : '';
  const ledgerExtra = opts.ledger
    ? ` · 来源 ${esc(M.TASK_SOURCES[t.source || 'self'] || '自办')}${t.assigner ? ' · 交办/责任 ' + esc(t.assigner) : ''}${t.result ? ' · 结果：' + esc(String(t.result).slice(0, 40)) : ''}`
    : '';
  return `<div class="list-item ${overNow ? 'is-over' : ''}" draggable="true" data-prj="${esc(x.project.id)}" data-task="${esc(t.id)}" title="可以拖到上面的项目卡片里换项目">
    <i class="check ${done ? 'on' : ''}" data-prj="${esc(x.project.id)}" data-task="${esc(t.id)}"${forDate ? ` data-date="${forDate}"` : ''}></i>
    <div class="grow">
      <div class="${done ? 'done-text' : ''}">${opts.ledger ? stTag : ''}${t.priority === 'high' ? '<span class="tag red">重要</span> ' : ''}${t.focusDate === today() ? '<span class="tag green" title="今日三件事">今日</span> ' : ''}${esc(t.title)}</div>
      <div class="hint">
        ${isMobile() ? '' : `${showPrj ? esc(x.project.name) + ' · ' : ''}${x.module ? esc(x.module.name) + ' · 对接 ' + (x.module.owner ? esc(x.module.owner) : '未指定') : '未指定模块'}`}
        ${t.due ? ` · <span${overNow ? ' style="color:var(--red)"' : ''}>${esc(relDate(t.due))}${overDays ? '（' + overDays + ' 天）' : ''}</span>` : ' · 待安排'}
        ${rep}
        ${(t.fileId || t.filePath) ? (isMobile() ? ' · 已关联资料库文件' : ' · 已关联文件') : ''}${ledgerExtra}${(!isMobile() && t.createdAt) ? ' · 建于 ' + esc(t.createdAt) : ''}
      </div>
    </div>
    <span class="actions">
      ${(!isMobile() || opts.ledger) && !done && status !== 'doing' ? `<button class="btn-ghost sm" data-doing="${esc(x.project.id)}:${esc(t.id)}" title="标记为在办">开始办</button>` : ''}
      ${(!isMobile() || opts.ledger) && !done ? `<button class="btn-ghost sm" data-finish="${esc(x.project.id)}:${esc(t.id)}" title="办结并填写办理结果">办结</button>` : ''}
      ${(t.fileId || t.filePath) ? `<button class="icon-btn" data-openfile="${esc(t.filePath || '')}"${t.fileId ? ` data-fileid="${esc(t.fileId)}"` : ''} title="${isMobile() ? '打开资料库文件' : '打开关联文件'}：${esc(t.filePath || '')}"><svg viewBox="0 0 24 24"><path d="M8 12l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8"/></svg></button>` : ''}
      ${t.focusDate === today()
        ? `<button class="btn-ghost sm" data-unfocus="${esc(x.project.id)}:${esc(t.id)}" title="从今日三件事移出">取消今日</button>`
        : `<button class="btn-ghost sm" data-focus="${esc(x.project.id)}:${esc(t.id)}" title="设为今日三件事">设为今日</button>`}
      ${t.repeat === 'none' && t.due && t.due !== today() ? `<button class="btn-ghost sm" data-today="${esc(x.project.id)}:${esc(t.id)}" title="把截止日改到今天">挪到今天</button>` : ''}
      <button class="icon-btn" data-edit="${esc(x.project.id)}:${esc(t.id)}"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>
      <button class="icon-btn danger" data-del="${esc(x.project.id)}:${esc(t.id)}"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>
    </span>
  </div>`;
}

function monthInfo() {
  if (!cal) { const d = new Date(); cal = { y: d.getFullYear(), m: d.getMonth() }; }
  return cal;
}

/* 换月之后把选中的日期挪进当前显示的月，
   否则日历显示 10 月、右侧明细还是 11 月 21 日，两边对不上 */
function clampSelToMonth() {
  const { y, m } = monthInfo();
  const cur = new Date(selDate + 'T00:00:00');
  if (cur.getFullYear() === y && cur.getMonth() === m) return;
  const last = new Date(y, m + 1, 0).getDate();
  const day = Math.min(cur.getDate() || 1, last);
  selDate = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/* 年内周数（周一为一周起点） */
function weekNo(ds) {
  const d = new Date(ds + 'T00:00:00');
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const first = new Date(target.getFullYear(), 0, 4);
  return 1 + Math.round(((target - first) / 86400000 - 3 + ((first.getDay() + 6) % 7)) / 7);
}

function calHtml() {
  const { y, m } = cal;
  const first = new Date(y, m, 1);
  const startPad = first.getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startPad; i++) cells.push('<div class="cal-cell pad"></div>');
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dueN = M.allTasks().filter(x => x.task.due === ds && !M.restsOn(x.task, ds)).length;
    const doneN = M.historyOn(ds).length;
    // 每周第一格标一下年内周数，跨月时也能对上「第几周」
    const isWeekStart = (startPad + d - 1) % 7 === 0;
    cells.push(`<div class="cal-cell ${ds === today() ? 'today' : ''} ${ds === selDate ? 'sel' : ''}" data-date="${ds}">
      <div class="cal-day">${d}${isWeekStart ? `<span class="cal-week" title="第 ${weekNo(ds)} 周">W${weekNo(ds)}</span>` : ''}</div>
      ${dueN ? `<div class="cal-mark"><i class="cal-dot"></i>${dueN} 项到期</div>` : ''}
      ${doneN ? `<div class="cal-mark" style="color:var(--text-3)">完成 ${doneN}</div>` : ''}
    </div>`);
  }
  return `<div class="cal-grid">
    ${['日', '一', '二', '三', '四', '五', '六'].map(d => `<div class="cal-head">${d}</div>`).join('')}
    ${cells.join('')}
  </div>`;
}

/* 首页的「已逾期」卡片点进来时用：直接进任务页并只看逾期 */
/* 首页的「未来 7 天」点进来时用：直接到近期视图 */
/* ---------- 交办台账：批量转交办 / 笔记待办 / 打开本地文件 ---------- */
function ensureInbox(st) {
  let p = (st.projects || []).find(x => x.name === '收件箱');
  if (!p) {
    p = { id: uid(), name: '收件箱', owner: '', due: '', desc: '批量转进来的交办事项先放这里', modules: [], tasks: [], createdAt: today() };
    st.projects.unshift(p);
  }
  return p;
}

/* 手机端：项目与任务合并，新建任务直接进「收件箱」，不用先建项目 */
function mobileEnsureInbox() {
  const found = (store.load().projects || []).find(x => x.name === '收件箱');
  if (found) return found.id;
  let id = '';
  store.update(d => { id = ensureInbox(d).id; });
  return id;
}

function createFromLine(text, opts = {}) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  const parsed = opts.plain ? { title: raw } : parseQuickAdd(raw, { projects: store.load().projects });
  let ok = false;
  store.update(d => {
    const p = ensureInbox(d);
    p.tasks = p.tasks || [];
    p.tasks.unshift({
      id: uid(), title: parsed.title || raw, moduleId: '',
      due: opts.due || parsed.due || '',
      repeat: parsed.repeat || 'none', repeatDay: parsed.repeatDay, repeatN: parsed.repeatN, repeatDays: parsed.repeatDays || [],
      priority: parsed.priority || 'normal',
      source: opts.source || 'self', assigner: opts.assigner || '',
      doing: false, result: '', filePath: '',
      done: false, doneAt: null, lastDone: null, history: [], createdAt: today()
    });
    ok = true;
  });
  return ok;
}

function openLocalFile(pathText) {
  const p = String(pathText || '').trim();
  if (!p) return;
  if (window.workbenchDesktop && window.workbenchDesktop.openPath) {
    window.workbenchDesktop.openPath(p).then(res => {
      if (res && res.ok === false) toast('打不开：' + (res.error || '文件不存在或被移动'), 'warn', 3500);
    }).catch(() => toast('打开失败', 'warn'));
  } else {
    copyText(p).then(ok => toast(ok ? '浏览器版不能直接打开本地文件，已复制路径' : '复制路径失败', 'warn', 3000));
  }
}

async function readNotesForTodos() {
  const out = [];
  for (const slot of ['work', 'know']) {
    const ui = store.notesSlotUI(slot);
    const docs = (store.load().notesDocs || []).filter(d => (d.slot || 'work') === slot);
    let list = [];
    if (ui.source === 'mem') {
      list = docs.map(d => ({ path: d.name, name: d.name, text: String(d.content || '') }));
    } else {
      let disk = false;
      if (fsa.supported()) {
        try {
          const root = await fsa.restoreDir(slot, { silent: true });
          if (root) {
            let files = await fsa.listFiles(slot);
            if (files.length > 120) files = files.slice(0, 120);
            for (let i = 0; i < files.length; i += 12) {
              const chunk = files.slice(i, i + 12);
              const got = await Promise.all(chunk.map(async f => {
                let text = '';
                try { const r = await fsa.readFile(f.handle); text = String(r.text || ''); } catch { /* 单个文件跳过 */ }
                return { path: f.path, name: f.name, text };
              }));
              list.push(...got);
            }
            disk = true;
          }
        } catch { /* 回退内置库 */ }
      }
      if (!disk) list = docs.map(d => ({ path: d.name, name: d.name, text: String(d.content || '') }));
    }
    for (const it of list) out.push({ slot, path: it.path, name: it.name, text: it.text || '' });
  }
  return out;
}

function extractTodoLines(text) {
  const out = [];
  let fence = false;
  const lines = String(text || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^\s*(```|~~~)/.test(ln)) { fence = !fence; continue; }
    if (fence) continue;
    const m = /^\s*[-*+]\s+\[ \]\s+(.+)$/.exec(ln);
    if (m) out.push({ line: i + 1, text: m[1].trim().slice(0, 120) });
  }
  return out;
}

async function refreshNoteTodos(root) {
  const box = root.querySelector('#noteTodoBox');
  if (!box) return;
  try {
    const notes = await readNotesForTodos();
    if (!root.querySelector('#noteTodoBox')) return;
    const doneKeys = store.settings().noteTaskKeys || [];
    const items = [];
    for (const n of notes) {
      for (const td of extractTodoLines(n.text)) {
        const key = n.slot + '|' + n.path + '|' + td.text;
        if (doneKeys.includes(key)) continue;
        items.push({ slot: n.slot, path: n.path, name: n.name, text: td.text, line: td.line, key });
      }
    }
    noteTodosCache = items;
    if (!items.length) { box.innerHTML = `<div class='empty'>笔记里没有未勾选的 - [ ] 待办</div>`; return; }
    box.innerHTML = `<div class='hint mb6'>共 ${items.length} 条${items.length > 30 ? '（只显示前 30 条）' : ''}；点「转交办」会在「收件箱」建一条任务</div>` + items.slice(0, 30).map(it => `<div class='list-item'>
      <div class='grow'><div>${esc(it.text)}</div><div class='hint'>${esc(it.name)} · 第 ${it.line} 行 · ${it.slot === 'know' ? '知识' : '流程'}笔记</div></div>
      <button class='btn-ghost sm' data-notetask='${esc(it.key)}'>转交办</button>
      <button class='btn-ghost sm' data-noteopen data-slot='${esc(it.slot)}' data-path='${esc(it.path)}'>打开</button>
    </div>`).join('');
    box.querySelectorAll('[data-notetask]').forEach(b => b.addEventListener('click', () => {
      const it = noteTodosCache.find(x => x.key === b.dataset.notetask);
      if (!it) return;
      createFromLine(it.text, { source: 'note' });
      store.update(d => { d.settings.noteTaskKeys = (d.settings.noteTaskKeys || []).concat(it.key).slice(-300); });
      toast('已转为交办事项（收件箱）', 'ok');
      mount(root);
    }));
    box.querySelectorAll('[data-noteopen]').forEach(b => b.addEventListener('click', () => {
      store.update(d => { d.notesUI.pendingOpen = { slot: b.dataset.slot, note: b.dataset.path, section: '' }; d.settings.notesSlot = b.dataset.slot; });
      location.hash = '#/notes';
    }));
  } catch (e) {
    if (root.querySelector('#noteTodoBox')) box.innerHTML = `<div class='hint'>扫描笔记失败：${esc(e.message || String(e))}</div>`;
  }
}

export function showUpcoming() {
  tab = 'upcoming';
  prjFilter = '';
  onlyOver = false;
}

export function showOverdue() {
  onlyOver = true;
  tab = 'today';
  prjFilter = '';
}

export function openLedger() {
  tab = 'ledger';
  onlyOver = false;
  prjFilter = '';
}

export function mount(root) {
  const prjs = store.load().projects;
  const t = today();
  // 项目被删（或恢复备份后 id 变了）时筛选值会悬空：列表空白、下拉却显示「全部项目」
  if (prjFilter && !prjs.some(p => p.id === prjFilter)) prjFilter = '';
  const overN = M.overdue().length;

  let body = '';
  if (tab === 'today') {
    const inP = x => !prjFilter || x.project.id === prjFilter;
    const todo = onlyOver ? M.overdue().filter(inP) : M.dueToday().filter(inP);
    const backlog = M.noDue().filter(inP).slice(0, 12);
    const done = M.historyOn(t).filter(inP);
    const pct = todo.length + done.length ? Math.round(done.length / (todo.length + done.length) * 100) : 0;
    body = `
      <div class="card mb12" style="padding:10px 14px">
        <div class="row-between mb6"><span class="hint">今日进度</span><span class="hint">已完成 ${done.length} / ${todo.length + done.length}（${pct}%）</span></div>
        <div class="progress"><i style="width:${pct}%"></i></div>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <div class="card-head">
            <div class="card-title">${onlyOver ? '已逾期' : '今天要做'}（${todo.length}）</div>
            ${todo.length && !onlyOver ? '<button class="btn-ghost sm" id="doneTodayAll">全部完成</button>' : ''}
          </div>
          ${todo.length ? todo.map(x => taskRow(x)).join('') : `<div class="empty">${onlyOver ? '没有逾期任务，保持住' : '今天没有到期任务'}</div>`}
        </div>
        <div>
          <div class="card">
            <div class="card-head"><div class="card-title">今天已完成（${done.length}）</div></div>
            ${done.length ? done.map(x => taskRow(x)).join('') : '<div class="empty">还没有勾选完成的任务</div>'}
          </div>
          <div class="card">
            <div class="card-head"><div class="card-title">待安排（无截止日）</div></div>
            ${backlog.length ? backlog.map(x => taskRow(x)).join('') : '<div class="empty">干净</div>'}
          </div>
        </div>
      </div>`;
  } else if (tab === 'upcoming') {
    const up = M.upcoming(7).filter(x => !prjFilter || x.project.id === prjFilter);
    const byDate = {};
    up.forEach(x => { (byDate[x.task.due] = byDate[x.task.due] || []).push(x); });
    body = Object.keys(byDate).length ? Object.keys(byDate).sort().map(d => `
      <div class="card">
        <div class="card-head"><div class="card-title">${esc(d)} · ${esc(relDate(d))}</div><span class="hint">${byDate[d].length} 项</span></div>
        ${byDate[d].map(x => taskRow(x)).join('')}
      </div>`).join('') : '<div class="card"><div class="empty">未来 7 天没有排期任务</div></div>';
  } else if (tab === 'ledger') {
    const all = M.allTasks();
    const td = today();
    const dw = new Date(td + 'T00:00:00').getDay() === 0 ? 7 : new Date(td + 'T00:00:00').getDay();
    const weekEnd = dateAdd(7 - dw, td);
    const doneOf = x => M.isDone(x.task, td);
    const overOf = x => (x.task.repeat || 'none') === 'none' && !doneOf(x) && x.task.due && x.task.due < td;
    const weekOf = x => !doneOf(x) && x.task.due && x.task.due >= td && x.task.due <= weekEnd;
    const doingOf = x => !doneOf(x) && !!x.task.doing;
    const todoOf = x => !doneOf(x) && !x.task.doing;
    const filters = [
      { k: 'open', label: '全部未办结', n: all.filter(x => !doneOf(x)).length },
      { k: 'todo', label: '待办', n: all.filter(todoOf).length },
      { k: 'doing', label: '在办', n: all.filter(doingOf).length },
      { k: 'overdue', label: '超期', n: all.filter(overOf).length },
      { k: 'week', label: '本周到期', n: all.filter(weekOf).length },
      { k: 'done', label: '已办结', n: all.filter(doneOf).length },
      { k: 'all', label: '全部', n: all.length }
    ];
    const match = { open: x => !doneOf(x), todo: todoOf, doing: doingOf, overdue: overOf, week: weekOf, done: doneOf, all: () => true };
    const funnel = match[ledgerFilter] || match.open;
    const rows = all.filter(funnel).filter(x => !prjFilter || x.project.id === prjFilter)
      .sort((a, b) => (doneOf(a) ? 1 : 0) - (doneOf(b) ? 1 : 0) || M.byDueThenPriority(a, b));
    body = `
      <div class="card mb12">
        <div class="row wrap" style="gap:6px">
          ${filters.map(f => `<span class="tag ${ledgerFilter === f.k ? 'blue' : ''}" data-lfilter="${f.k}" style="cursor:pointer">${f.label} ${f.n}</span>`).join('')}
        </div>
        <div class="hint mt8">来源 / 交办人 / 办理结果在编辑任务或任务行「办结」里填；「本周到期」按本周日截止；超期只算不重复的任务。</div>
      </div>
      <div class="grid grid-2 mb12">
        ${isMobile() ? mobileBatchCardHTML() : `<div class="card">
          <div class="card-head"><div class="card-title">从会议纪要 / 材料批量转交办</div><span class="hint">每行：事项 | 责任人 | 完成时限</span></div>
          <textarea id="meetLines" rows="4" placeholder="例：宣传方案定稿 | 张三 | 2026-12-31&#10;对接会务 | 李四 | 下周一"></textarea>
          <div class="row mt8 wrap"><button class="btn primary sm" id="meetToTasks">转为交办事项（进「收件箱」）</button><span class="hint">时限可写 明天 / 下周一 / 12月31日 / 2026-12-31；事项里也能带 #项目 !高</span></div>
        </div>`}
        <div class="card">
          <div class="card-head"><div class="card-title">笔记里没勾的待办</div><span class="hint">${isMobile() ? '来自笔记里的待办' : '来自笔记正文的 - [ ]'}</span></div>
          <div id="noteTodoBox"><div class="hint">正在扫描笔记…</div></div>
        </div>
      </div>
      <div class="card ledger-list">
        ${rows.length ? rows.map(x => taskRow(x, true, '', { ledger: true })).join('') : '<div class="empty">没有符合条件的交办事项</div>'}
      </div>`;
  } else {
    const sel = M.historyOn(selDate).filter(x => !prjFilter || x.project.id === prjFilter);
    // 每个工作日任务在周末是「休息」，不该出现在这天的到期清单里（和「近期」口径一致）
    const due_sel = M.allTasks().filter(x => x.task.due === selDate && !M.restsOn(x.task, selDate) && (!prjFilter || x.project.id === prjFilter));
    body = `
      <div class="card">
        <div class="card-head">
          <div class="card-title">${cal.y} 年 ${cal.m + 1} 月</div>
          <div class="row">
            <button class="btn sm" data-mv="-1">上月</button>
            <button class="btn sm" data-mv="0">回本月</button>
            <button class="btn sm" id="btnToday">今天</button>
            <button class="btn sm" data-mv="1">下月</button>
          </div>
        </div>
        ${calHtml()}
      </div>
      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><div class="card-title">${selDate} · 当天已完成（${sel.length}）</div></div>
          ${sel.length ? sel.map(x => taskRow(x, true, selDate)).join('') : '<div class="empty">这天没有完成记录</div>'}
        </div>
        <div class="card">
          <div class="card-head"><div class="card-title">${selDate} · 到期任务</div>
            <button class="btn sm" data-add="sel">在此日新增</button></div>
          ${due_sel.length ? due_sel.map(x => taskRow(x, true, selDate)).join('') : '<div class="empty">这天没有到期任务</div>'}
        </div>
      </div>`;
  }

  root.innerHTML = `
    <div class="row-between mb12 wrap">
      <div class="row wrap grow">
        <button class="btn primary${isMobile() ? ' m-hide' : ''}" id="newPrj"><svg viewBox="0 0 24 24" class="mini"><path d="M12 5v14M5 12h14"/></svg>新建项目</button>
        <button class="${isMobile() ? 'btn primary' : 'btn'}" id="newTask">${isMobile() ? '＋ 新建任务' : '快速新增任务'}</button>
        <select id="prjFilter" class="${isMobile() ? 'm-hide' : ''}" style="max-width:190px" title="只看某个项目">
          <option value="">全部项目</option>
          ${prjs.map(p => `<option value="${esc(p.id)}" ${prjFilter === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select>
        <button class="btn sm ${onlyOver ? 'primary' : ''}" id="btnOver" title="只列出已经过了截止日的任务">只看逾期${overN ? `（${overN}）` : ''}</button>
        <button class="btn sm danger${isMobile() ? ' m-hide' : ''}" id="btnClearDone" title="删除所有项目里「已完成的一次性任务」">清除已完成</button>
      </div>
    </div>

    <div class="grid grid-cards mb12${isMobile() ? ' m-hide' : ''}">
      ${prjs.length ? prjs.map(p => {
    const pr = M.progress(p);
    // 这个项目里已经超过截止日、还没做的（重复任务按周期滚，不算逾期）
    const pOver = (p.tasks || []).filter(x => x.repeat === 'none' && !x.done && x.due && x.due < t).length;
    const pDue = (p.tasks || []).filter(x => x.repeat === 'none' && !x.done && x.due === t).length;
    return `<div class="card" data-pid="${esc(p.id)}" style="padding:13px 14px">
          <div class="row-between">
            <div class="row">
              <div class="card-title">${esc(p.name)}</div>
              ${pDue ? `<span class="tag blue" data-pdue="${esc(p.id)}" style="cursor:pointer" title="只看这个项目的今日到期">今日 ${pDue}</span>` : ''}
              ${pOver ? `<span class="tag red" data-pover="${esc(p.id)}" style="cursor:pointer" title="只看这个项目的逾期任务">逾期 ${pOver}</span>` : ''}
            </div>
            <span class="row">
              <button class="icon-btn" data-pedit="${esc(p.id)}"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>
              <button class="icon-btn danger" data-pdel="${esc(p.id)}"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>
            </span>
          </div>
          <div class="hint mb8">${p.desc ? esc(p.desc) + ' · ' : ''}${p.owner ? '负责人 ' + esc(p.owner) : ''}${p.due ? ' · 截止 ' + esc(p.due) : ''}</div>
          <div class="progress"><i style="width:${pr}%"></i></div>
          <div class="row-between mt6">
            <span class="hint">${(p.tasks || []).filter(t => M.isDone(t)).length}/${(p.tasks || []).length} 项完成</span>
            <span class="row" style="gap:4px">
              <button class="btn-ghost sm" data-pdone="${esc(p.id)}">全部完成</button>
              <button class="btn-ghost sm" data-pclear="${esc(p.id)}">清除已完成</button>
              <button class="btn-ghost sm" data-tadd="${esc(p.id)}">+ 任务</button>
            </span>
          </div>
          ${(p.modules || []).length ? `<div class="mt12">${p.modules.map(m => `<span class="tag blue" style="margin:2px 4px 2px 0">${esc(m.name)} · ${esc(m.owner || '未指定')}</span>`).join('')}</div>` : ''}
        </div>`;
  }).join('') : '<div class="card"><div class="empty">还没有项目，先新建一个吧</div></div>'}
    </div>

    <div class="tabbar">
      <div class="tab ${tab === 'today' ? 'on' : ''}" data-tab="today">今日</div>
      <div class="tab ${tab === 'upcoming' ? 'on' : ''}" data-tab="upcoming">近期（7 天）</div>
      <div class="tab ${tab === 'cal' ? 'on' : ''}" data-tab="cal">日历</div>
      <div class="tab ${tab === 'ledger' ? 'on' : ''}" data-tab="ledger">交办台账</div>
    </div>
    ${body}
  `;

  // 拖拽：把任务拖到某个项目卡片上 = 移动到那个项目
  root.querySelectorAll('.list-item[draggable]').forEach(el => {
    el.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/plain', el.dataset.prj + ':' + el.dataset.task);
      e.dataTransfer.effectAllowed = 'move';
    });
  });
  root.querySelectorAll('[data-pid]').forEach(card => {
    card.addEventListener('dragover', e => { e.preventDefault(); card.style.outline = '2px dashed var(--accent)'; });
    card.addEventListener('dragleave', () => { card.style.outline = ''; });
    card.addEventListener('drop', e => {
      e.preventDefault();
      card.style.outline = '';
      const pid = card.dataset.pid;
      const raw = String(e.dataTransfer.getData('text/plain') || '');
      const [fromId, taskId] = raw.split(':');
      if (!pid || !fromId || !taskId) return;
      if (fromId === pid) { toast('这个任务已经在该项目里了'); return; }
      let moved = '';
      store.update(d => {
        const from = d.projects.find(p => p.id === fromId);
        const to = d.projects.find(p => p.id === pid);
        if (!from || !to) return;
        const idx = (from.tasks || []).findIndex(t => t.id === taskId);
        if (idx < 0) return;
        const [task] = from.tasks.splice(idx, 1);
        // 目标项目里没有同 id 的模块就清掉模块归属，免得不显示
        if (task.moduleId && !(to.modules || []).some(m => m.id === task.moduleId)) task.moduleId = '';
        to.tasks = to.tasks || [];
        to.tasks.unshift(task);
        moved = to.name;
      });
      if (moved) { toast('已移动到「' + moved + '」', 'ok'); mount(root); }
    });
  });

  // 批量：整个项目一键完成 / 清掉已完成
  root.querySelectorAll('[data-pdone]').forEach(b => b.addEventListener('click', async () => {
    const p = store.load().projects.find(x => x.id === b.dataset.pdone);
    if (!p) return;
    const d = today();
    // 周末休息的「每个工作日」任务不算未完成，别把它一起标成今天完成（会污染热力图和周报）
    const pending = (p.tasks || []).filter(t => !M.isDone(t) && !M.restsOn(t, d));
    if (!pending.length) { toast('这个项目没有需要完成的任务', 'warn'); return; }
    if (!(await confirmBox('全部标记完成', `把《${p.name}》里 ${pending.length} 个未完成任务都标记为完成？`, '全部完成'))) return;
    store.update(st => {
      const pr = st.projects.find(x => x.id === p.id);
      if (!pr) return;               // 确认期间项目被删了
      (pr.tasks || []).forEach(t => {
        if (M.isDone(t) || M.restsOn(t, d)) return;
        t.history = t.history || [];
        if (t.repeat === 'none') { t.done = true; t.doneAt = new Date(d + 'T12:00:00').toISOString(); }
        t.lastDone = d;
        t.history.push({ date: d, at: new Date().toISOString() });
      });
    });
    toast('已全部标记完成', 'ok'); mount(root);
  }));

  root.querySelectorAll('[data-pclear]').forEach(b => b.addEventListener('click', async () => {
    const p = store.load().projects.find(x => x.id === b.dataset.pclear);
    if (!p) return;
    const done = (p.tasks || []).filter(t => M.isDone(t)).length;
    if (!done) { toast('这个项目没有已完成的任务', 'warn'); return; }
    if (!(await confirmBox('清除已完成任务', `删除《${p.name}》里 ${done} 个已完成任务？相关完成记录也会一起消失。`, '删除'))) return;
    store.update(st => {
      const pr = st.projects.find(x => x.id === p.id);
      if (pr) pr.tasks = (pr.tasks || []).filter(t => !M.isDone(t));
    });
    toast('已清除'); mount(root);
  }));

  const doneAll = root.querySelector('#doneTodayAll');
  if (doneAll) doneAll.addEventListener('click', async () => {
    const list = M.dueToday();
    if (!list.length) return;
    if (!(await confirmBox('今天全部完成', `把今天到期 / 逾期的 ${list.length} 个任务都标记为完成？`, '全部完成'))) return;
    const d = today();
    store.update(st => {
      for (const x of list) {
        const pr = st.projects.find(p => p.id === x.project.id);
        const t = pr && (pr.tasks || []).find(y => y.id === x.task.id);
        if (!t || M.isDone(t)) continue;
        t.history = t.history || [];
        if (t.repeat === 'none') { t.done = true; t.doneAt = new Date(d + 'T12:00:00').toISOString(); }
        t.lastDone = d;
        t.history.push({ date: d, at: new Date().toISOString() });
      }
    });
    toast('已全部完成', 'ok'); mount(root);
  });

  root.querySelectorAll('[data-tab]').forEach(el => el.addEventListener('click', () => { tab = el.dataset.tab; if (tab === 'cal') monthInfo(); mount(root); }));
  root.querySelectorAll('.check').forEach(c => c.addEventListener('click', () => {
    M.toggleTask(c.dataset.prj, c.dataset.task, c.dataset.date || undefined);
    mount(root);
  }));
  root.querySelector('#newPrj').addEventListener('click', () => editProject(null, () => mount(root)));
  const pf = root.querySelector('#prjFilter');
  if (pf) pf.addEventListener('change', () => { prjFilter = pf.value; mount(root); });
  const bo = root.querySelector('#btnOver');
  if (bo) bo.addEventListener('click', () => { onlyOver = !onlyOver; mount(root); });

  // 全项目批量清理：只删「一次性且已完成」的任务，重复任务删掉会丢周期定义
  const bcd = root.querySelector('#btnClearDone');
  if (bcd) bcd.addEventListener('click', async () => {
    const n = M.allTasks().filter(x => x.task.repeat === 'none' && x.task.done).length;
    if (!n) { toast('没有已完成的一次性任务', 'warn'); return; }
    if (!(await confirmBox('清除所有已完成任务',
      `删除所有项目里 ${n} 个已完成的一次性任务？\n\n它们的完成记录也会一起消失（热力图和周报里的对应数字会变）。`,
      '删除'))) return;
    store.update(d => {
      (d.projects || []).forEach(p => {
        p.tasks = (p.tasks || []).filter(t => !(t.repeat === 'none' && t.done));
      });
    });
    toast(`已清除 ${n} 个任务`, 'ok');
    mount(root);
  });

  // 点「今日 N」= 只看这个项目的今日到期
  root.querySelectorAll('[data-pdue]').forEach(el => el.addEventListener('click', e => {
    e.stopPropagation();
    prjFilter = el.dataset.pdue;
    onlyOver = false;
    tab = 'today';
    mount(root);
  }));

  // 点项目卡片上的「逾期 N」= 只看这个项目的逾期任务
  root.querySelectorAll('[data-pover]').forEach(el => el.addEventListener('click', e => {
    e.stopPropagation();
    prjFilter = el.dataset.pover;
    onlyOver = true;
    tab = 'today';
    mount(root);
  }));

  root.querySelectorAll('[data-pedit]').forEach(b => b.addEventListener('click', e => {    e.stopPropagation(); editProject(b.dataset.pedit, () => mount(root));
  }));
  root.querySelectorAll('[data-pdel]').forEach(b => b.addEventListener('click', async e => {
    e.stopPropagation();
    const p = store.load().projects.find(x => x.id === b.dataset.pdel);
    if (!p) { toast('项目已不存在，刷新一下再试', 'warn'); return; }
    const total = (p.tasks || []).length;
    const done = (p.tasks || []).filter(x => M.isDone(x)).length;
    const tail = total ? `及其中 ${total} 个任务（已完成 ${done} 个）？完成记录会一起消失，热力图和周报里的数字会变。` : '？';
    if (await confirmBox('删除项目', `删除「${p.name}」${tail}`)) {
      store.update(d => { d.projects = d.projects.filter(x => x.id !== p.id); });
      toast('已删除'); mount(root);
    }
  }));
  root.querySelectorAll('[data-tadd]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); editTask(b.dataset.tadd, null, null, () => mount(root));
  }));
  root.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const [p, t2] = b.dataset.edit.split(':'); editTask(p, t2, null, () => mount(root));
  }));
  root.querySelectorAll('[data-today]').forEach(b => b.addEventListener('click', () => {
    const [pid, tid] = b.dataset.today.split(':');
    store.update(d => {
      const pr = d.projects.find(p => p.id === pid);
      const tk = pr && (pr.tasks || []).find(x => x.id === tid);
      if (tk) tk.due = today();
    });
    toast('截止日已改到今天', 'ok');
    mount(root);
  }));

  root.querySelectorAll('[data-focus]').forEach(b => b.addEventListener('click', () => {
    const [pid, tid] = b.dataset.focus.split(':');
    const res = M.setFocus(pid, tid, today());
    if (!res.ok) { toast(res.full ? '今日三件事已满（3 件），先去首页移出一件' : '没找到这个任务', 'warn'); return; }
    toast('已设为今日三件事', 'ok');
    mount(root);
  }));
  root.querySelectorAll('[data-unfocus]').forEach(b => b.addEventListener('click', () => {
    const [pid, tid] = b.dataset.unfocus.split(':');
    M.setFocus(pid, tid, '');
    toast('已移出今日三件事', 'ok');
    mount(root);
  }));

  root.querySelectorAll('[data-doing]').forEach(b => b.addEventListener('click', () => {
    const [pid, tid] = b.dataset.doing.split(':');
    store.update(d => {
      const prj = d.projects.find(x => x.id === pid);
      const t = prj && (prj.tasks || []).find(x => x.id === tid);
      if (t) t.doing = true;
    });
    toast('已标记为在办', 'ok');
    mount(root);
  }));
  root.querySelectorAll('[data-finish]').forEach(b => b.addEventListener('click', () => {
    const [pid, tid] = b.dataset.finish.split(':');
    const prj = store.load().projects.find(x => x.id === pid);
    const t = prj && (prj.tasks || []).find(x => x.id === tid);
    if (!t) { toast('没找到这个任务', 'warn'); return; }
    modal({
      title: '办结：' + t.title, okText: '办结',
      body: `<label class="field"><span>办理结果（可空）</span><textarea rows="3" data-f="result" placeholder="例：已答复 / 已上报 / 已办结">${esc(t.result || '')}</textarea></label>`,
      onOk(body) {
        const r = body.querySelector('[data-f="result"]').value.trim();
        M.completeTask(pid, tid, r);
        toast('已办结', 'ok');
        mount(root);
        return true;
      }
    });
  }));
  root.querySelectorAll('[data-openfile]').forEach(b => b.addEventListener('click', () => {
    if (isMobile() && b.dataset.fileid) { openStoredFile(b.dataset.fileid); return; }
    openLocalFile(b.dataset.openfile);
  }));

  if (tab === 'ledger') {
    root.querySelectorAll('[data-lfilter]').forEach(el => el.addEventListener('click', () => { ledgerFilter = el.dataset.lfilter; rerender(() => mount(root)); }));
    if (isMobile()) {
      wireMobileMeet(root);
    } else {
      const meetBtn = root.querySelector('#meetToTasks');
      if (meetBtn) meetBtn.addEventListener('click', () => {
        const box = root.querySelector('#meetLines');
        const lines = String(box ? box.value : '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        if (!lines.length) { toast('先输入几行「事项 | 责任人 | 时限」', 'warn'); return; }
        let made = 0;
        for (const line of lines) {
          const cleanLine = line.replace(/^[-*+·]\s*/, '');
          if (/^议定事项|^（每行/.test(cleanLine)) continue;
          const parts = cleanLine.split(/[|｜]/).map(s => s.trim());
          const title = parts[0] || '';
          if (!title) continue;
          let due = '';
          if (parts[2]) { const pd = parseQuickAdd(parts[2], { projects: store.load().projects }); due = pd.due || ''; }
          if (createFromLine(title, { source: 'meeting', assigner: parts[1] || '', due })) made++;
        }
        if (!made) { toast('没有识别到有效的事项行', 'warn'); return; }
        toast(`已生成 ${made} 条交办事项（收件箱）`, 'ok');
        mount(root);
      });
    }
    refreshNoteTodos(root);
  }

  root.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    const [p, t2] = b.dataset.del.split(':');
    if (await confirmBox('删除任务', '确定删除这条任务？')) {
      store.update(d => {
        const prj = d.projects.find(x => x.id === p);
        if (prj) prj.tasks = (prj.tasks || []).filter(x => x.id !== t2);
      });
      toast('已删除'); mount(root);
    }
  }));

  const nt = root.querySelector('#newTask');
  if (nt) nt.addEventListener('click', () => {
    if (isMobile()) {
      const pid = mobileEnsureInbox();
      editTask(pid, null, tab === 'cal' ? selDate : today(), () => mount(root));
      return;
    }
    if (!prjs.length) { toast('请先新建项目', 'warn'); return; }
    const defDue = tab === 'cal' ? selDate : today();
    const m = modal({
      title: '快速新增任务', okText: '添加',
      body: `<label class="field"><span>任务内容（支持一句话：明天交报告 #项目 !高）</span>
          <input type="text" data-f="title" placeholder="例：明天 交报告 #项目A !高"></label>
        <div class="hint mb10" id="qaPreview">能识别：今天 / 明天 / 周几 / 下周一 / 3 天后 / 月底 / 每月5号 / 每3天 / 每周五 / !高 / #项目</div>
        <label class="field"><span>归属项目</span><select data-f="pid">${prjs.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
        <div class="grid grid-2">
          <label class="field"><span>截止日</span><input type="date" data-f="due" value="${defDue}"></label>
          <label class="field"><span>优先级</span><select data-f="priority"><option value="normal">普通</option><option value="high">高</option></select></label>
        </div>
        <label class="field"><span>重复</span><select data-f="repeat">
            <option value="none">不重复</option><option value="daily">每天</option><option value="weekday">每个工作日</option><option value="weekly">每周</option>
            <option value="monthly">每月某日</option><option value="everyN">每 N 天</option><option value="days">自定义周几</option>
          </select></label>
        <div class="rep-extra" data-rep="monthly" hidden><label class="field"><span>每月几号</span><input type="number" min="1" max="31" data-f="repeatDay" value="1"></label></div>
        <div class="rep-extra" data-rep="everyN" hidden><label class="field"><span>每隔几天</span><input type="number" min="1" max="365" data-f="repeatN" value="3"></label></div>
        <div class="rep-extra" data-rep="days" hidden><div class="field"><span>每周哪几天</span><div class="row wrap" style="gap:10px">
          ${['一', '二', '三', '四', '五', '六', '日'].map((n, i) => `<label class="row" style="gap:4px;font-size:12.5px"><input type="checkbox" data-f="repeatDays" value="${i + 1}" style="width:auto"> 周${n}</label>`).join('')}
        </div></div></div>`,
      onOk(body) {
        const gv = f => (body.querySelector('[data-f="' + f + '"]') || {}).value || '';
        const rawTitle = gv('title').trim();
        if (!rawTitle) { toast('请填写任务内容', 'warn'); return false; }
        const parsed = parseQuickAdd(rawTitle, { projects: store.load().projects });
        const title = parsed.title || rawTitle;
        const gid = gv('pid');
        const repeat = gv('repeat') || 'none';
        let repeatDay = null, repeatN = null, repeatDays = [];
        if (repeat === 'monthly') repeatDay = Math.min(31, Math.max(1, parseInt(gv('repeatDay'), 10) || 1));
        if (repeat === 'everyN') repeatN = Math.min(999, Math.max(1, parseInt(gv('repeatN'), 10) || 1));
        if (repeat === 'days') {
          repeatDays = [...body.querySelectorAll('[data-f="repeatDays"]:checked')].map(el => Number(el.value));
          if (!repeatDays.length) { toast('自定义周几至少要选一天', 'warn'); return false; }
        }
        let due = gv('due');
        if (repeat !== 'none' && !due) due = today();
        const priority = gv('priority') || 'normal';
        store.update(d => {
          const prj = d.projects.find(x => x.id === gid);
          if (!prj) return;          // 弹窗开着时项目被删了
          prj.tasks = prj.tasks || [];
          prj.tasks.push({ id: uid(), title, due, moduleId: '', repeat, priority, repeatDay, repeatN, repeatDays, source: 'self', assigner: '', doing: false, result: '', filePath: '', done: false, doneAt: null, lastDone: null, history: [], createdAt: today() });
        });
        toast('已添加', 'ok'); return true;
      },
      done: () => mount(root)
    });
    // 自然语言解析：输入时实时把识别到的信息填进下面字段（之后仍可手动改）
    const titleEl = m.body.querySelector('[data-f="title"]');
    const repSel = m.body.querySelector('[data-f="repeat"]');
    if (repSel) repSel.addEventListener('change', () => syncRepeatExtras(m.body));
    syncRepeatExtras(m.body);
    if (titleEl) {
      titleEl.addEventListener('input', () => {
        const parsed = parseQuickAdd(titleEl.value, { projects: store.load().projects });
        const set = (f, v) => {
          const el = m.body.querySelector('[data-f="' + f + '"]');
          if (el && v !== undefined && v !== null && v !== '') el.value = v;
        };
        if (parsed.due) set('due', parsed.due);
        if (parsed.repeat !== 'none') {
          set('repeat', parsed.repeat);
          if (parsed.repeat === 'monthly' && parsed.repeatDay) set('repeatDay', parsed.repeatDay);
          if (parsed.repeat === 'everyN' && parsed.repeatN) set('repeatN', parsed.repeatN);
          if (parsed.repeat === 'days') {
            m.body.querySelectorAll('[data-f="repeatDays"]').forEach(cb => { cb.checked = parsed.repeatDays.includes(Number(cb.value)); });
          }
          syncRepeatExtras(m.body);
        }
        if (parsed.priority === 'high') set('priority', 'high');
        if (parsed.projectId) set('pid', parsed.projectId);
        const prev = m.body.querySelector('#qaPreview');
        if (prev) {
          const bits = [];
          if (parsed.due) bits.push('截止 ' + parsed.due);
          if (parsed.repeat !== 'none') bits.push(M.repeatLabel(parsed));
          if (parsed.priority === 'high') bits.push('高优先级');
          if (parsed.project) bits.push('项目「' + parsed.project + '」');
          const leftover = parsed.title !== parsed.raw ? ' · 标题「' + parsed.title + '」' : '';
          prev.textContent = bits.length ? '识别到：' + bits.join(' · ') + leftover : '能识别：今天 / 明天 / 周几 / 下周一 / 3 天后 / 月底 / 每月5号 / 每3天 / 每周五 / !高 / #项目';
        }
      });
    }
  });

  root.querySelectorAll('[data-mv]').forEach(b => b.addEventListener('click', () => {
    const v = Number(b.dataset.mv);
    if (v === 0) { const d = new Date(); cal = { y: d.getFullYear(), m: d.getMonth() }; }
    else {
      monthInfo();
      let nm = cal.m + v, ny = cal.y;
      if (nm < 0) { nm = 11; ny--; } if (nm > 11) { nm = 0; ny++; }
      cal = { y: ny, m: nm };
    }
    clampSelToMonth();
    mount(root);
  }));
  const btToday = root.querySelector('#btnToday');
  if (btToday) btToday.addEventListener('click', () => {
    const d = new Date();
    cal = { y: d.getFullYear(), m: d.getMonth() };
    selDate = today();       // 「回本月」只挪月份，这个连选中日期一起回到今天
    mount(root);
  });
  root.querySelectorAll('.cal-cell[data-date]').forEach(c => c.addEventListener('click', () => { selDate = c.dataset.date; mount(root); }));
  const addSel = root.querySelector('[data-add="sel"]');
  if (addSel) addSel.addEventListener('click', () => {
    if (!prjs.length) { toast('请先新建项目', 'warn'); return; }
    editTask(prjs[0].id, null, selDate, () => mount(root));
  });
}
