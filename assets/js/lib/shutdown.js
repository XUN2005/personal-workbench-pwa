import * as store from './store.js';
import * as M from './model.js';
import * as journal from './journal.js';
import { esc, uid, modal, toast, today, dateAdd } from './ui.js';

const DRAFT_KEY = 'wb.shutdown.draft';
const INBOX = '收件箱';

function readDraft(t) {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    return d && d.date === t ? d : null;
  } catch { return null; }
}
function writeDraft(d) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* 写满就算了，不影响收尾 */ } }
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* 忽略 */ } }

function openList() {
  const t = today();
  const out = [];
  const seen = new Set();
  const add = (x, kind) => {
    const key = x.project.id + ':' + x.task.id;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...x, kind });
  };
  for (const x of M.focusOn(t)) if (!M.isDone(x.task, t)) add(x, 'focus');
  for (const x of M.dueToday()) if (!M.isDone(x.task, t)) add(x, 'due');
  return out;
}

/* 打开 5 分钟收尾：完成 → 顺延 → 明天三件事 → 一句心情 */
export function openShutdown(onDone) {
  const t = today();
  const tm = dateAdd(1);
  const entry = journal.get(t);
  const existing = readDraft(t);
  const draft = {
    date: t,
    acts: (existing && existing.acts) || {},
    plan: (existing && Array.isArray(existing.plan)) ? existing.plan.slice(0, 3) : ['', '', ''],
    mood: existing ? (existing.mood || '') : (entry ? (entry.mood || '') : ''),
    note: existing ? (existing.note || '') : (entry ? (entry.note || '') : '')
  };
  const persist = () => writeDraft(draft);
  const doneToday = M.historyOn(t).length;
  const items = openList();

  const rowHtml = x => {
    const key = x.project.id + ':' + x.task.id;
    const sel = draft.acts[key] || '';
    return `<div class="sd-row" data-row="${esc(key)}">
      <div class="grow">
        <div>${esc(x.task.title)}</div>
        <div class="hint">${esc(x.project.name)} · ${x.task.due ? '截止 ' + esc(x.task.due) : '无截止日'}${x.kind === 'focus' ? ' · 今日三件事' : ''}</div>
      </div>
      <div class="sd-seg" data-key="${esc(key)}">
        <button type="button" class="btn sm" data-act="done" title="标记为今天完成">✓ 完成</button>
        <button type="button" class="btn sm ${sel === 'today' ? 'primary' : ''}" data-act="today">今天补</button>
        <button type="button" class="btn sm ${sel === 'tomorrow' ? 'primary' : ''}" data-act="tomorrow">明天</button>
        <button type="button" class="btn sm ${sel === 'drop' ? 'primary' : ''}" data-act="drop">放弃</button>
      </div>
    </div>`;
  };

  const body = `
    <div class="hint mb12">今天已划掉 <b id="sdDoneCount">${doneToday}</b> 项。做不完很正常——把没做完的放到明天，或者放下。</div>
    <div class="sd-sec-t">还没做完的（<span id="sdOpenCount">${items.length}</span>）</div>
    ${items.length ? `<div class="hint mb6">每件选一个去向；不选就保持原样。「完成」会立刻记到今天。</div>
      <div id="sdOpenList">${items.map(rowHtml).join('')}</div>`
      : '<div class="empty" style="padding:14px">今天的任务都处理完了，很棒。</div>'}
    <div class="sd-sec-t">明天三件事</div>
    <div class="hint mb6">写下的会直接成为明天的任务（截止日和「今日三件事」都记到明天）。</div>
    ${[0, 1, 2].map(i => `<label class="field"><input type="text" data-plan="${i}" value="${esc(draft.plan[i] || '')}" placeholder="${i === 0 ? '明天最重要的一件事' : i === 1 ? '第二件' : '第三件（可空）'}"></label>`).join('')}
    <div class="sd-sec-t">今天的一句心情 / 收获</div>
    <div class="sd-moods">${journal.MOODS.map(m => `<button type="button" class="btn sm ${draft.mood === m.v ? 'primary' : ''}" data-mood="${esc(m.v)}">${m.e} ${esc(m.v)}</button>`).join('')}</div>
    <label class="field mt8"><textarea rows="2" data-note placeholder="今天学到或感受到的一句话（可空）">${esc(draft.note || '')}</textarea></label>
  `;

  const m = modal({
    title: '今日收尾 · 5 分钟', wide: true, okText: '完成收尾', cancelText: '稍后再说', body,
    onOk(pBody) {
      const acts = draft.acts || {};
      let anyFull = false;
      for (const key of Object.keys(acts)) {
        const cut = key.indexOf(':');
        if (cut < 0) continue;
        const res = M.applyCarry(key.slice(0, cut), key.slice(cut + 1), acts[key]);
        if (res && res.full) anyFull = true;
      }
      const plan = [0, 1, 2]
        .map(i => { const el = pBody.querySelector('[data-plan="' + i + '"]'); return el ? el.value.trim() : ''; })
        .filter(Boolean);
      if (plan.length) {
        store.update(st => {
          let inbox = (st.projects || []).find(p => p.name === INBOX);
          if (!inbox) {
            inbox = { id: uid(), name: INBOX, owner: '', due: '', desc: '收尾时写下的明天三件事先放这里', modules: [], tasks: [], createdAt: t };
            st.projects.unshift(inbox);
          }
          inbox.tasks = inbox.tasks || [];
          let used = M.countFocus(st, tm, null);
          for (const title of plan) {
            const canFocus = used < M.FOCUS_MAX;
            inbox.tasks.push({
              id: uid(), title, moduleId: '', due: tm, repeat: 'none', priority: 'normal',
              done: false, doneAt: null, lastDone: null, history: [], createdAt: t,
              focusDate: canFocus ? tm : '', focusAt: canFocus ? new Date().toISOString() : ''
            });
            if (canFocus) used++;
          }
        });
      }
      const noteEl = pBody.querySelector('[data-note]');
      journal.set(t, {
        mood: draft.mood || (entry && entry.mood) || '',
        note: noteEl ? noteEl.value.trim() : (draft.note || ''),
        shutdownAt: new Date().toISOString()
      });
      clearDraft();
      toast('已收尾，明天见', 'ok');
      if (anyFull) toast('明天三件事已经满了，顺延项只改了截止日', 'warn', 3500);
      return true;
    },
    done: () => { if (onDone) onDone(); }
  });

  const el = m.body;
  el.addEventListener('click', e => {
    const actBtn = e.target.closest('[data-act]');
    const moodBtn = e.target.closest('[data-mood]');
    if (moodBtn) {
      draft.mood = draft.mood === moodBtn.dataset.mood ? '' : moodBtn.dataset.mood;
      el.querySelectorAll('[data-mood]').forEach(b => b.classList.toggle('primary', b.dataset.mood === draft.mood));
      persist();
      return;
    }
    if (!actBtn) return;
    const seg = actBtn.closest('.sd-seg');
    if (!seg) return;
    const key = seg.dataset.key || '';
    const cut = key.indexOf(':');
    if (cut < 0) return;
    const pid = key.slice(0, cut), tid = key.slice(cut + 1);
    if (actBtn.dataset.act === 'done') {
      M.toggleTask(pid, tid, t);
      const row = actBtn.closest('.sd-row');
      if (row) row.remove();
      delete draft.acts[key];
      const list = el.querySelector('#sdOpenList');
      const left = list ? list.querySelectorAll('.sd-row').length : 0;
      const cnt = el.querySelector('#sdOpenCount'); if (cnt) cnt.textContent = String(left);
      const dc = el.querySelector('#sdDoneCount'); if (dc) dc.textContent = String(Number(dc.textContent || '0') + 1);
      persist();
      toast('已记入今天完成', 'ok');
      return;
    }
    const act = actBtn.dataset.act;
    draft.acts[key] = draft.acts[key] === act ? undefined : act;
    if (!draft.acts[key]) delete draft.acts[key];
    seg.querySelectorAll('[data-act]').forEach(b => b.classList.toggle('primary', b === actBtn && draft.acts[key] === act));
    persist();
  });
  el.addEventListener('input', e => {
    const planEl = e.target.closest('[data-plan]');
    const noteEl = e.target.closest('[data-note]');
    if (planEl) { draft.plan[Number(planEl.dataset.plan) || 0] = planEl.value; persist(); }
    else if (noteEl) { draft.note = noteEl.value; persist(); }
  });
}
