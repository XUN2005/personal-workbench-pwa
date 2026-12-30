import * as store from './store.js';
import * as M from './model.js';
import { parseQuickAdd } from './quickparse.js';
import { esc, uid, modal, toast, today, dateAdd } from './ui.js';

const INBOX = '收件箱';
const TAG_BODY = '[^\\s#，。、；：！？,.;:!?（）()\\[\\]【】「」『』]{1,12}';
const TAG_PARSE_RE = new RegExp('#' + TAG_BODY, 'g');

/* 页内快速记录（浏览器版也能用；桌面版还可以用全局快捷键呼出独立小窗） */
export function openQuickCapture(onDone) {
  if (window.__WB_MOBILE__) return openMobileQuickCapture(onDone);
  let mode = 'jot';
  const body = `
    <div class="row-between mb10">
      <div class="row" style="gap:6px">
        <button type="button" class="btn sm primary" data-qmode="jot">随手记</button>
        <button type="button" class="btn sm" data-qmode="task">加任务</button>
      </div>
      <span class="hint">Enter 保存 · Esc 关闭</span>
    </div>
    <input type="text" data-qinput placeholder="记一句…" autocomplete="off">
    <div class="hint mt8" data-qhint>默认存为随手记 · #标签会被识别</div>`;
  const m = modal({
    title: '快速记录', okText: '存入', cancelText: '关闭', body,
    onOk(pBody) {
      const input = pBody.querySelector('[data-qinput]');
      const text = input.value.trim();
      if (!text) { input.focus(); return false; }
      if (mode === 'jot') {
        const tags = (text.match(TAG_PARSE_RE) || []).map(t => t.slice(1));
        store.update(d => {
          d.jots.unshift({ id: uid(), text, tags, pinned: false, archived: false, createdAt: new Date().toISOString() });
        });
        toast('已存入随手记', 'ok');
      } else {
        const p = parseQuickAdd(text, { projects: store.load().projects || [] });
        const title = p.title || text;
        const due = p.due || today();
        store.update(d => {
          let prj = p.projectId ? (d.projects || []).find(x => x.id === p.projectId) : null;
          if (!prj) prj = (d.projects || []).find(x => x.name === INBOX);
          if (!prj) {
            prj = { id: uid(), name: INBOX, owner: '', due: '', desc: '快速记录进来的待办先放这里', modules: [], tasks: [], createdAt: today() };
            d.projects.unshift(prj);
          }
          prj.tasks = prj.tasks || [];
          prj.tasks.unshift({
            id: uid(), title, due, moduleId: '', repeat: p.repeat || 'none', priority: p.priority || 'normal',
            repeatDay: p.repeatDay, repeatN: p.repeatN, repeatDays: p.repeatDays || [],
            done: false, doneAt: null, lastDone: null, history: [], createdAt: today()
          });
        });
        toast('已加到「' + (p.project || INBOX) + '」', 'ok');
      }
      if (onDone) onDone();
      return true;
    }
  });
  const el = m.body;
  const input = el.querySelector('[data-qinput]');
  const hintEl = el.querySelector('[data-qhint]');
  function updateHint() {
    if (mode === 'jot') { hintEl.textContent = '默认存为随手记 · #标签会被识别'; return; }
    const p = parseQuickAdd(input.value, { projects: store.load().projects || [] });
    const bits = [];
    if (p.due) bits.push('截止 ' + p.due);
    if (p.repeat !== 'none') bits.push(M.repeatLabel(p));
    if (p.priority === 'high') bits.push('高优先级');
    if (p.project) bits.push('项目「' + p.project + '」');
    hintEl.textContent = bits.length
      ? '识别到：' + bits.join(' · ') + (p.title && p.title !== p.raw ? ' · 标题「' + p.title + '」' : '')
      : '能识别：明天 / 下周一 / 月底 / 每月5号 / 每3天 / 每周五 / !高 / #项目';
  }
  function setMode(next) {
    mode = next;
    el.querySelectorAll('[data-qmode]').forEach(b => b.classList.toggle('primary', b.dataset.qmode === next));
    input.placeholder = next === 'task' ? '说一句任务，例：明天交报告 #项目A !高' : '记一句…';
    updateHint();
    input.focus();
  }
  el.querySelectorAll('[data-qmode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.qmode)));
  input.addEventListener('input', updateHint);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const yes = document.querySelector('#modalWrap .modal-mask [data-a="yes"]');
      if (yes) yes.click();
    }
  });
  setMode('jot');
  input.focus();
}

/* ---------- 手机端：点选控件，不要求打符号（桌面端版本保持不变） ---------- */
function openMobileQuickCapture(onDone) {
  let mode = 'task';
  let dueTouched = false, highTouched = false, prjTouched = false;
  const prjs = (store.load().projects || []).slice();
  const allTags = Array.from(new Set((store.load().jots || []).flatMap(j => j.tags || []))).sort();
  const pickedTags = new Set();
  const body = `
    <div class="row" style="gap:6px">
      <button type="button" class="btn sm primary" data-qmode="task">加任务</button>
      <button type="button" class="btn sm" data-qmode="jot">随手记</button>
    </div>
    <label class="field mt10"><span>写一句话</span>
      <input type="text" data-qinput placeholder="例如：明天下午交材料" autocomplete="off"></label>
    <div data-qtask>
      <div class="qrow"><span class="qlabel">截止</span><input type="date" data-qdue style="flex:1"></div>
      <div class="row wrap mb8" style="gap:6px">
        <button type="button" class="btn-ghost sm" data-qdueset="0">今天</button>
        <button type="button" class="btn-ghost sm" data-qdueset="1">明天</button>
        <button type="button" class="btn-ghost sm" data-qdueset="nextmon">下周一</button>
      </div>
      <div class="qrow"><span class="qlabel">重要</span><label class="switch"><input type="checkbox" data-qhigh style="width:auto"> 加急 / 重要</label></div>
      <label class="field"><span>放到哪个项目</span>
        <select data-qprj>
          <option value="">收件箱</option>
          ${prjs.filter(p => p.name !== INBOX).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
        </select></label>
      <div class="hint" data-qpreview style="min-height:18px"></div>
    </div>
    <div data-qjot hidden>
      ${allTags.length ? `<div class="field"><span>标签（可不选，点一下选中）</span><div class="tagpick" data-qtags>${allTags.map(t => `<span class="tag" data-qtag="${esc(t)}" style="cursor:pointer">${esc(t)}</span>`).join('')}</div></div>` : '<div class="hint">没有标签；可在「随手记」页里加</div>'}
    </div>`;
  const m = modal({
    title: '快速记录', okText: '保存', cancelText: '关闭', body,
    onOk(pBody) {
      const input = pBody.querySelector('[data-qinput]');
      const text = input.value.trim();
      if (!text) { input.focus(); toast('先写一句话', 'warn'); return false; }
      if (mode === 'jot') {
        const tags = [...pickedTags];
        store.update(d => { d.jots.unshift({ id: uid(), text, tags, pinned: false, archived: false, createdAt: new Date().toISOString() }); });
        toast('已存到随手记', 'ok');
      } else {
        const p = parseQuickAdd(text, { projects: store.load().projects || [] });
        const title = p.title || text;
        const due = pBody.querySelector('[data-qdue]').value || today();
        const priority = pBody.querySelector('[data-qhigh]').checked ? 'high' : 'normal';
        const pid = pBody.querySelector('[data-qprj]').value;
        let where = INBOX;
        store.update(d => {
          let prj = pid ? (d.projects || []).find(x => x.id === pid) : null;
          if (!prj) prj = (d.projects || []).find(x => x.name === INBOX);
          if (!prj) { prj = { id: uid(), name: INBOX, owner: '', due: '', desc: '快速记录进来的待办先放这里', modules: [], tasks: [], createdAt: today() }; d.projects.unshift(prj); }
          prj.tasks = prj.tasks || [];
          prj.tasks.unshift({
            id: uid(), title, due, moduleId: '', repeat: p.repeat || 'none', priority,
            repeatDay: p.repeatDay, repeatN: p.repeatN, repeatDays: p.repeatDays || [],
            source: 'self', assigner: '', doing: false, result: '', filePath: '',
            done: false, doneAt: null, lastDone: null, history: [], createdAt: today()
          });
          where = prj.name;
        });
        toast('已加到「' + where + '」', 'ok');
      }
      if (onDone) onDone();
      return true;
    }
  });
  const el = m.body;
  const input = el.querySelector('[data-qinput]');
  const prev = el.querySelector('[data-qpreview]');
  const dueEl = el.querySelector('[data-qdue]');
  const highEl = el.querySelector('[data-qhigh]');
  const prjEl = el.querySelector('[data-qprj]');
  const taskBox = el.querySelector('[data-qtask]');
  const jotBox = el.querySelector('[data-qjot]');
  const nextMonday = () => {
    const wd = new Date(today() + 'T00:00:00').getDay();
    const w = wd === 0 ? 7 : wd;
    return dateAdd(((1 - w + 7) % 7) || 7);
  };
  function updatePreview() {
    if (mode !== 'task') return;
    const p = parseQuickAdd(input.value, { projects: store.load().projects || [] });
    const sel = prjEl.options[prjEl.selectedIndex];
    prev.textContent = '将保存为：' + (p.title || input.value.trim() || '（还没写）') + ' · 截止 ' + (dueEl.value || today()) + (highEl.checked ? ' · 重要' : '') + ' · ' + (sel ? sel.textContent : INBOX);
  }
  function refreshFromText() {
    const p = parseQuickAdd(input.value, { projects: store.load().projects || [] });
    if (!dueTouched) dueEl.value = p.due || today();
    if (!highTouched) highEl.checked = p.priority === 'high';
    if (!prjTouched) prjEl.value = (p.projectId && prjs.some(x => x.id === p.projectId)) ? p.projectId : '';
    updatePreview();
  }
  input.addEventListener('input', () => { if (mode === 'task') refreshFromText(); });
  dueEl.addEventListener('change', () => { dueTouched = true; updatePreview(); });
  highEl.addEventListener('change', () => { highTouched = true; updatePreview(); });
  prjEl.addEventListener('change', () => { prjTouched = true; updatePreview(); });
  el.querySelectorAll('[data-qdueset]').forEach(b => b.addEventListener('click', () => {
    const v = b.dataset.qdueset;
    dueEl.value = v === '' ? '' : v === 'nextmon' ? nextMonday() : dateAdd(Number(v));
    dueTouched = true;
    updatePreview();
  }));
  el.querySelectorAll('[data-qtag]').forEach(t => t.addEventListener('click', () => {
    const name = t.dataset.qtag;
    if (pickedTags.has(name)) pickedTags.delete(name); else pickedTags.add(name);
    t.classList.toggle('blue');
  }));
  el.querySelectorAll('[data-qmode]').forEach(b => b.addEventListener('click', () => {
    mode = b.dataset.qmode;
    el.querySelectorAll('[data-qmode]').forEach(x => x.classList.toggle('primary', x.dataset.qmode === mode));
    taskBox.hidden = mode !== 'task';
    jotBox.hidden = mode !== 'jot';
    input.placeholder = mode === 'task' ? '例如：明天下午交材料' : '记一句…';
    if (mode === 'task') refreshFromText();
  }));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const yes = document.querySelector('#modalWrap .modal-mask [data-a="yes"]');
      if (yes) yes.click();
    }
  });
  dueEl.value = today();
  refreshFromText();
  input.focus();
}
