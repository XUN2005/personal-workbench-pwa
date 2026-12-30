import * as store from './store.js';
import * as journal from './journal.js';
import * as M from './model.js';
import { today, toast } from './ui.js';

let timer = null;

function minutesOf(hhmm, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return fallback;
  return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
}

function notify(title, msg) {
  try {
    if (window.workbenchDesktop && window.workbenchDesktop.notify) {
      window.workbenchDesktop.notify(title, msg);
      return;
    }
  } catch { /* 通知失败就退回页内提示 */ }
  if (document.visibilityState === 'visible') toast(msg, '', 5000);
}

/* 每天一次：收尾提醒 / 待办提醒。只用本地通知，不联网；不显示具体任务标题 */
export function check() {
  const st = store.settings();
  const t = today();
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  if (st.shutdownReminder && st.lastShutdownNotify !== t && !journal.has(t)) {
    const target = minutesOf(st.shutdownTime, 18 * 60 + 30);
    if (cur >= target && cur - target <= 6 * 60) {
      store.setSetting('lastShutdownNotify', t);
      notify('今日收尾', '花 5 分钟收个尾：把没做完的放到明天，写下明天三件事。');
    }
  }
  if (st.taskReminder && st.lastTaskNotify !== t) {
    const target = minutesOf(st.taskReminderTime, 9 * 60);
    if (cur >= target && cur - target <= 6 * 60) {
      store.setSetting('lastTaskNotify', t);
      const due = M.dueToday().length;
      const over = M.overdue().length;
      notify('今日待办提醒', `今天到期 / 待办 ${due} 项（含逾期 ${over} 项）。打开工作台看看今天的交办。`);
    }
  }
}

export function start() {
  if (timer) return;
  check();
  timer = setInterval(check, 30000);
}
