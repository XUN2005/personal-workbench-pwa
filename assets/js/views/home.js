import * as store from '../lib/store.js';
import * as M from '../lib/model.js';
import * as shutdown from '../lib/shutdown.js';
import * as journal from '../lib/journal.js';
import * as health from '../lib/health.js';
import { esc, today, relDate, modal, toast, dateAdd } from '../lib/ui.js';
import { TEMPLATES, enabledTemplateKeys } from '../lib/templates-config.js';

export const meta = { key: 'home', title: '今天', sub: '' };

function greet() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了，早点休息';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  if (h < 23) return '晚上好';
  return '夜深了';
}

/* 生活模板卡片上的一句话状态 */
function lifeSub(key, t) {
  const d = store.load();
  switch (key) {
    case 'habits': {
      const hs = d.habits || [];
      if (!hs.length) return '还没有习惯';
      const done = hs.filter(h => h.log && h.log[t]).length;
      return done + '/' + hs.length + ' 已打卡';
    }
    case 'mood': {
      const e = journal.get(t);
      return (e && (e.mood || e.note)) ? '今天已记' : '今天还没记';
    }
    case 'ledger': {
      const month = String(t).slice(0, 7);
      const list = (d.ledger || []).filter(x => String(x.date || '').startsWith(month));
      if (!list.length) return '本月还没记';
      const exp = list.filter(x => x.type !== 'income').reduce((a, b) => a + (Number(b.amount) || 0), 0);
      return '本月支出 ¥' + exp.toFixed(2).replace(/\.00$/, '');
    }
    case 'books': {
      const list = d.books || [];
      const reading = list.filter(b => b.status === 'reading').length;
      return reading ? '在读 ' + reading + ' 本' : (list.length ? '共 ' + list.length + ' 本' : '还没有书');
    }
    case 'workouts': {
      const dow = new Date(t + 'T00:00:00').getDay();
      const start = dateAdd(-((dow === 0 ? 7 : dow) - 1), t);
      const n = (d.workouts || []).filter(x => x.date && x.date >= start && x.date <= t).length;
      return n ? '本周 ' + n + ' 次' : '本周还没记';
    }
    case 'flashcards': {
      const list = d.cards || [];
      if (!list.length) return '还没有卡片';
      const due = list.filter(c => !c.due || c.due <= t).length;
      return '待复习 ' + due + ' 张';
    }
    case 'health': {
      const log = health.logOf(t);
      const g = health.goals();
      return '喝水 ' + (Number(log.water) || 0) + '/' + g.water + ' · 起身 ' + (Number(log.move) || 0) + '/' + g.move;
    }
    default: return '';
  }
}

/* 从任务里挑今日三件事（点一下即选中，最多 3 件） */
function pickFocusModal(root) {
  const t = today();
  const used = new Set(M.focusOn(t).map(x => x.project.id + ':' + x.task.id));
  const cand = M.allTasks()
    .filter(x => !M.isDone(x.task, t) && !M.restsOn(x.task, t) && !used.has(x.project.id + ':' + x.task.id))
    .sort(M.byDueThenPriority);
  const slots = Math.max(0, M.FOCUS_MAX - M.focusOn(t).length);
  const rows = cand.slice(0, 40);
  const m = modal({
    title: '挑选今日三件事', okText: '完成', cancelText: '关闭',
    body: `<div class="hint mb12">今天还有 ${slots} 个位置。点一下就成为今天的三件事，任务本身不会变。</div>
      <div style="max-height:52vh;overflow:auto">
      ${rows.length ? rows.map(x => {
        const key = x.project.id + ':' + x.task.id;
        return `<div class="list-item">
          <div class="grow">
            <div>${x.task.priority === 'high' ? '<span class="tag red">重要</span> ' : ''}${esc(x.task.title)}</div>
            <div class="hint">${esc(x.project.name)}${x.task.due ? ' · ' + esc(relDate(x.task.due)) : ' · 无截止日'}</div>
          </div>
          <button class="btn sm" data-pick="${esc(key)}">设为今天</button>
        </div>`;
      }).join('') : '<div class="empty">没有可挑的未完成任务</div>'}
      </div>`,
    onOk() { return true; }
  });
  m.body.addEventListener('click', e => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    const key = b.dataset.pick;
    const cut = key.indexOf(':');
    if (cut < 0) return;
    const res = M.setFocus(key.slice(0, cut), key.slice(cut + 1), t);
    if (!res.ok) { toast(res.full ? '今天的三个位置满了，先移出一件再选' : '没找到这个任务', 'warn'); return; }
    toast('已设为今天的三件事', 'ok');
    m.close();
    mount(root);
  });
}

export function mount(root) {
  const t = today();
  const dt = new Date();
  const week = ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()];
  const st = store.settings();
  const focus = M.focusOn(t);
  const focusDone = focus.filter(x => M.isDone(x.task, t)).length;
  const due = M.dueToday();
  const dueShown = due.slice(0, 5);
  const entry = journal.get(t);
  const lifeKeys = enabledTemplateKeys(st);
  const life = TEMPLATES.filter(x => lifeKeys.includes(x.key));

  root.innerHTML = `
    <div class="m-home-head">
      <div class="m-home-greet">${esc(greet())}</div>
      <div class="hint">${t} 星期${week}${entry ? ' · 今日已收尾' : ''}</div>
    </div>

    <div class="card mb12">
      <div class="card-head">
        <div class="card-title">今日三件事</div>
        <span class="hint">${focusDone}/${focus.length} 已做</span>
      </div>
      ${focus.length ? focus.map(x => {
        const done = M.isDone(x.task, t);
        return `<div class="list-item">
          <i class="check ${done ? 'on' : ''}" data-prj="${esc(x.project.id)}" data-task="${esc(x.task.id)}"></i>
          <div class="grow">
            <div class="${done ? 'done-text' : ''}">${esc(x.task.title)}</div>
            <div class="hint">${esc(x.project.name)}${x.task.due ? ' · ' + esc(relDate(x.task.due)) : ''}</div>
          </div>
          <button class="icon-btn" data-dropfocus="${esc(x.project.id)}:${esc(x.task.id)}" title="移出今日三件事"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        </div>`;
      }).join('') : '<div class="empty">今天还没定三件事</div>'}
      ${focus.length < M.FOCUS_MAX ? '<button class="btn sm wide mt8" id="btnPickFocus">从任务里选</button>' : ''}
    </div>

    <div class="card mb12">
      <div class="card-head"><div class="card-title">今日到期</div>${due.length ? `<span class="hint">${due.length} 项</span>` : ''}</div>
      ${due.length ? dueShown.map(x => `
        <div class="list-item">
          <i class="check" data-prj="${esc(x.project.id)}" data-task="${esc(x.task.id)}"></i>
          <div class="grow">
            <div>${esc(x.task.title)}</div>
            <div class="hint">${esc(x.project.name)} · ${esc(relDate(x.task.due))}</div>
          </div>
        </div>`).join('') + (due.length > 5 ? `<a class="btn-ghost sm wide mt6" href="#/tasks">还有 ${due.length - 5} 条，去任务里看</a>` : '') : '<div class="empty">今天没有到期任务</div>'}
    </div>

    <button class="btn primary wide" id="btnShutdown">${entry ? '调整今日收尾' : '开始收尾'}</button>

    ${life.length ? `<div class="m-life-title">生活</div>
    <div class="m-life-grid">
      ${life.map(x => `<a class="m-life-tile" href="${x.href}">
        <span class="m-life-emoji">${x.emoji}</span>
        <span class="m-life-main">
          <span class="m-life-name">${esc(x.name)}</span>
          <span class="m-life-sub">${esc(lifeSub(x.key, t))}</span>
        </span>
      </a>`).join('')}
    </div>` : ''}

    <div class="hint mt12" style="text-align:center">数据只在这台手机上</div>
  `;

  root.querySelectorAll('.check').forEach(c => c.addEventListener('click', () => {
    M.toggleTask(c.dataset.prj, c.dataset.task);
    mount(root);
  }));
  root.querySelectorAll('[data-dropfocus]').forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.dropfocus;
    const cut = key.indexOf(':');
    if (cut < 0) return;
    M.setFocus(key.slice(0, cut), key.slice(cut + 1), '');
    toast('已移出今日三件事', 'ok');
    mount(root);
  }));
  const pickBtn = root.querySelector('#btnPickFocus');
  if (pickBtn) pickBtn.addEventListener('click', () => pickFocusModal(root));
  const shutBtn = root.querySelector('#btnShutdown');
  if (shutBtn) shutBtn.addEventListener('click', () => shutdown.openShutdown(() => mount(root)));
}
