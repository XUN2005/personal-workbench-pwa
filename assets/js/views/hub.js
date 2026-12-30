import * as store from '../lib/store.js';
import * as M from '../lib/model.js';
import * as tasksView from './tasks.js';
import { esc, today } from '../lib/ui.js';

export const meta = { key: 'hub', title: '全部模块', sub: '' };

export function mount(root) {
  const t = today();
  const dt = new Date();
  const week = ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()];
  const st = store.settings();
  const privacy = !!st.privacy;
  const due = M.dueToday().length;
  const over = M.overdue().length;
  const focus = M.focusOn(t);
  const focusDone = focus.filter(x => M.isDone(x.task, t)).length;
  const habits = store.load().habits || [];
  const habitDone = habits.filter(h => h.log && h.log[t]).length;
  const hour = dt.getHours();
  const greet = hour < 6 ? '夜深了，早点休息' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
  const tile = (name, emoji, href, sensitive) => (privacy && sensitive) ? '' : `<a class='hub-item' href='${href}'><span class='hub-emoji'>${emoji}</span><span class='hub-name'>${esc(name)}</span></a>`;
  const groups = [
    { title: '工作', items: [
      tile('任务管理', '✅', '#/tasks'), tile('交办台账', '📋', '#/tasks'), tile('材料模板', '📄', '#/materials'),
      tile('笔记', '📔', '#/notes'), tile('随手记', '📝', '#/jots', true), tile('学习计划', '🎓', '#/study'),
      tile('数据统计', '📊', '#/stats')
    ] },
    { title: '生活', items: [
      tile('习惯打卡', '🔥', '#/habits'), tile('心情日记', '😊', '#/mood', true), tile('记账', '💰', '#/ledger', true),
      tile('读书计划', '📚', '#/books'), tile('健身记录', '🏃', '#/workouts'), tile('闪卡', '🃏', '#/flashcards'),
      tile('双链图谱', '🕸️', '#/graph'), tile('健康管理', '❤️', '#/health', true)
    ] },
    { title: '数据与安全', items: [
      tile('资料库', '🗂️', '#/files'), tile('数据与互传', '🔄', '#/sync'), tile('账号密码', '🔐', '#/vault', true),
      tile('系统设置', '⚙️', '#/system')
    ] }
  ];
  root.innerHTML = `
    <div class='hub-head'>
      <div class='row-between'>
        <div>
          <div class='hub-greet'>${greet}</div>
          <div class='hint'>${t} 星期${week}${privacy ? ' · 隐私模式' : ''}</div>
        </div>
        <div class='hub-avatar'>${privacy ? '隐' : '工'}</div>
      </div>
      <div class='hub-stats'>
        <div class='hub-stat'><b>${due}</b><span>今日待办</span></div>
        <div class='hub-stat'><b>${focusDone}/${focus.length}</b><span>今日三件事</span></div>
        <div class='hub-stat'><b>${habitDone}/${habits.length}</b><span>习惯打卡</span></div>
        <div class='hub-stat'><b class='${over ? 'red' : ''}'>${over}</b><span>已逾期</span></div>
      </div>
    </div>
    ${groups.map(g => `<section class='hub-group'><div class='hub-group-title'>${g.title}</div><div class='hub-grid'>${g.items.filter(Boolean).join('')}</div></section>`).join('')}
    <div class='hint' style='text-align:center;margin-top:18px'>默认离线 · 数据只在这台设备上 · 可选加密云同步</div>
  `;
  const ledgerTile = [...root.querySelectorAll('.hub-item')].find(a => a.textContent.includes('交办台账'));
  if (ledgerTile) ledgerTile.addEventListener('click', e => { e.preventDefault(); tasksView.openLedger(); location.hash = '#/tasks'; });
}
