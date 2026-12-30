import * as store from './store.js';
import { today, dateAdd } from './ui.js';

export function projects() { return store.load().projects; }

export function allTasks() {
  const out = [];
  for (const p of projects()) {
    for (const t of (p.tasks || [])) {
      const mod = (p.modules || []).find(m => m.id === t.moduleId);
      out.push({ task: t, project: p, module: mod || null });
    }
  }
  return out;
}

/* 周一为一周起点，和日历视图的列顺序一致 */
function weekStart(date) {
  const d = new Date(date + 'T00:00:00');
  const dow = d.getDay() === 0 ? 7 : d.getDay();
  return dateAdd(-(dow - 1), date);
}

const isWeekend = date => {
  const w = new Date(date + 'T00:00:00').getDay();
  return w === 0 || w === 6;
};

const isoWeekday = date => {
  const w = new Date(date + 'T00:00:00').getDay();
  return w === 0 ? 7 : w;
};
const monthLastDay = date => {
  const d = new Date(date + 'T00:00:00');
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
};
const daysBetween = (from, to) =>
  Math.round((new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')) / 86400000);

/* 这一天是否需要做这个任务（不活跃的日子不出现、不算逾期/没做完）。
   重复方式：none / daily / weekday / weekly / monthly / everyN / days */
export function restsOn(t, date) {
  if (t.repeat === 'weekday') return isWeekend(date);
  if (t.repeat === 'days') {
    const list = Array.isArray(t.repeatDays) ? t.repeatDays.map(Number) : [];
    return !list.includes(isoWeekday(date));
  }
  if (t.repeat === 'monthly') {
    const want = Number(t.repeatDay) || (t.due ? Number(t.due.slice(8, 10)) : 0);
    if (!want) return false;
    return Number(date.slice(8, 10)) !== Math.min(want, monthLastDay(date));
  }
  if (t.repeat === 'everyN') {
    const n = Math.max(1, Number(t.repeatN) || 1);
    if (!t.due || date < t.due) return true;
    return daysBetween(t.due, date) % n !== 0;
  }
  return false;
}

/* date 默认今天：传了日期就按那天判断（日历视图要靠它显示正确勾选态） */
export function isDone(t, date) {
  const d = typeof date === 'string' && date ? date : today();
  if (t.repeat === 'daily' || t.repeat === 'weekday' || t.repeat === 'everyN' || t.repeat === 'days') return t.lastDone === d;
  if (t.repeat === 'weekly') return !!t.lastDone && weekStart(t.lastDone) === weekStart(d);
  if (t.repeat === 'monthly') return !!t.lastDone && String(t.lastDone).slice(0, 7) === d.slice(0, 7);
  return !!t.done;
}

/* 列表排序：截止日在前，同日高优先级靠前，再按项目名，保证每次都一样 */
export function byDueThenPriority(a, b) {
  const ad = a.task.due || '9999-12-31';
  const bd = b.task.due || '9999-12-31';
  if (ad !== bd) return ad.localeCompare(bd);
  const ap = a.task.priority === 'high' ? 0 : 1;
  const bp = b.task.priority === 'high' ? 0 : 1;
  if (ap !== bp) return ap - bp;
  return String(a.project.name || '').localeCompare(String(b.project.name || ''));
}

export function dueToday() {
  const t = today();
  return allTasks().filter(x => !isDone(x.task, t) && !restsOn(x.task, t) && x.task.due && x.task.due <= t)
    .sort(byDueThenPriority);
}

export function overdue() {
  const t = today();
  // 重复任务按周期滚，不算逾期（否则每日任务第二天就永远是红的）
  return allTasks().filter(x => x.task.repeat === 'none' && !isDone(x.task, t) && x.task.due && x.task.due < t)
    .sort(byDueThenPriority);
}

export function noDue() {
  return allTasks().filter(x => !isDone(x.task) && !x.task.due);
}

export function upcoming(days = 7) {
  const t = today(), end = dateAdd(days);
  return allTasks().filter(x => !isDone(x.task, t) && !restsOn(x.task, x.task.due) && x.task.due && x.task.due > t && x.task.due <= end)
    .sort(byDueThenPriority);
}

export function historyOn(date) {
  const out = [];
  for (const x of allTasks()) {
    const hs = x.task.history || [];
    if (hs.some(h => (typeof h === 'string' ? h : h.date) === date)) out.push(x);
    else if (x.task.repeat === 'none' && x.task.done && String(x.task.doneAt || '').slice(0, 10) === date) out.push(x);
  }
  return out;
}

/* date 默认今天；日历视图点某天要记在那一天，不能都算到今天 */
export function toggleTask(projectId, taskId, date) {
  const d = typeof date === 'string' && date ? date : today();
  store.update(st => {
    const p = st.projects.find(x => x.id === projectId);
    if (!p) return;
    const task = (p.tasks || []).find(x => x.id === taskId);
    if (!task) return;
    task.history = task.history || [];
    if (isDone(task, d)) {
      if (task.repeat === 'none') { task.done = false; task.doneAt = null; }
      task.lastDone = null;
      task.history = task.history.filter(h => {
        const hd = typeof h === 'string' ? h : h.date;
        if (task.repeat === 'weekly') return weekStart(hd) !== weekStart(d);
        if (task.repeat === 'monthly') return String(hd).slice(0, 7) !== d.slice(0, 7);
        return hd !== d;
      });
    } else {
      if (task.repeat === 'none') { task.done = true; task.doneAt = new Date(d + 'T12:00:00').toISOString(); }
      task.lastDone = d;
      task.history.push({ date: d, at: new Date().toISOString() });
    }
  });
}

export function progress(p) {
  const ts = p.tasks || [];
  if (!ts.length) return 0;
  return Math.round(ts.filter(t => isDone(t)).length / ts.length * 100);
}

export function weeklyDone() {
  const t = today();
  let n = 0;
  for (let i = 0; i < 7; i++) n += historyOn(dateAdd(-i)).length;
  return n;
}

/* 重复方式的展示文案 */
export function repeatLabel(t) {
  const rep = (t && t.repeat) || 'none';
  if (rep === 'daily') return '每日';
  if (rep === 'weekday') return '每个工作日';
  if (rep === 'weekly') return '每周';
  if (rep === 'monthly') return `每月 ${Number(t.repeatDay) || '?'} 号`;
  if (rep === 'everyN') return `每 ${Math.max(1, Number(t.repeatN) || 1)} 天`;
  if (rep === 'days') {
    const names = ['一', '二', '三', '四', '五', '六', '日'];
    const list = (Array.isArray(t.repeatDays) ? t.repeatDays : []).map(Number).filter(n => n >= 1 && n <= 7);
    return list.length ? '每周' + list.map(n => names[n - 1]).join('、') : '每周';
  }
  return '';
}

/* ---------- 今日三件事 / 顺延 ---------- */
export const FOCUS_MAX = 3;

function taskByIdIn(st, projectId, taskId) {
  const p = (st.projects || []).find(x => x.id === projectId);
  return p ? (p.tasks || []).find(x => x.id === taskId) : null;
}

/* 某天被定为「三件事」的任务（含已完成，便于显示勾选态） */
export function focusOn(date = today()) {
  return allTasks().filter(x => x.task.focusDate === date)
    .sort((a, b) => String(a.task.focusAt || '').localeCompare(String(b.task.focusAt || '')));
}

export function countFocus(st, date, exceptTaskId) {
  let n = 0;
  for (const p of (st.projects || [])) {
    for (const t of (p.tasks || [])) {
      if (t.focusDate === date && t.id !== exceptTaskId) n++;
    }
  }
  return n;
}

/* 设为某天的三件事；空日期 = 取消。返回是否成功（满了会拒绝） */
export function setFocus(projectId, taskId, date) {
  const out = { ok: false, full: false };
  store.update(st => {
    const t = taskByIdIn(st, projectId, taskId);
    if (!t) return;
    if (!date) {
      t.focusDate = '';
      t.focusAt = '';
      out.ok = true;
      return;
    }
    if (t.focusDate === date) { out.ok = true; return; }
    if (countFocus(st, date, t.id) >= FOCUS_MAX) { out.full = true; return; }
    t.focusDate = date;
    t.focusAt = new Date().toISOString();
    out.ok = true;
  });
  return out;
}

/* 昨日没做完、今天需要处理的事：昨天选的三件事 + 昨天到期的一次性任务 */
export function carryOver() {
  const y = dateAdd(-1);
  const out = [];
  const seen = new Set();
  for (const x of focusOn(y)) {
    if (isDone(x.task, y)) continue;
    const key = x.project.id + ':' + x.task.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...x, kind: 'focus' });
  }
  for (const x of allTasks()) {
    const t = x.task;
    if (t.repeat !== 'none' || t.done || t.due !== y) continue;
    const key = x.project.id + ':' + t.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...x, kind: 'due' });
  }
  return out;
}

/* 处理顺延：today 今天补 / tomorrow 明天 / drop 放弃。
   原来选进三件事的 focusDate 跟着挪（目标天满了就只改截止日）；
   放弃 = 清 focusDate + 一次性任务清截止日，回到待安排 */
export function applyCarry(projectId, taskId, choice) {
  const t0 = today();
  const tm = dateAdd(1);
  const out = { ok: false, focused: false, full: false };
  store.update(st => {
    const t = taskByIdIn(st, projectId, taskId);
    if (!t) return;
    out.ok = true;
    if (choice === 'drop') {
      t.focusDate = '';
      t.focusAt = '';
      if ((t.repeat || 'none') === 'none') t.due = '';
      return;
    }
    const day = choice === 'tomorrow' ? tm : t0;
    const hadFocus = !!t.focusDate;
    if ((t.repeat || 'none') === 'none') t.due = day;
    if (hadFocus) {
      if (countFocus(st, day, t.id) >= FOCUS_MAX) {
        t.focusDate = '';
        t.focusAt = '';
        out.full = true;
      } else {
        t.focusDate = day;
        t.focusAt = new Date().toISOString();
        out.focused = true;
      }
    }
  });
  return out;
}

export function study() { return store.load().study; }

export function studyToday() {
  const t = today();
  return study().filter(s => (s.checkins || {})[t]);
}

/* ---------- 交办台账：状态 / 办结 ---------- */
export const TASK_SOURCES = { leader: '领导交办', meeting: '会议', doc: '来文', self: '自办', note: '笔记', other: '其他' };

export function taskStatus(t) {
  if (isDone(t)) return 'done';
  return t.doing ? 'doing' : 'todo';
}

/* 办结：写入办理结果并记到今天；重复任务只记今天这一次 */
export function completeTask(projectId, taskId, result) {
  const d0 = today();
  const out = { ok: false };
  store.update(st => {
    const t = taskByIdIn(st, projectId, taskId);
    if (!t) return;
    t.history = t.history || [];
    if (result !== undefined) t.result = String(result || '');
    if (!isDone(t, d0)) {
      if ((t.repeat || 'none') === 'none') { t.done = true; t.doneAt = new Date(d0 + 'T12:00:00').toISOString(); }
      t.lastDone = d0;
      t.history.push({ date: d0, at: new Date().toISOString() });
    }
    t.doing = false;
    t.completedAt = d0;
    out.ok = true;
  });
  return out;
}
