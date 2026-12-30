import * as store from '../lib/store.js';
import { esc, uid, toast, confirmBox, today, dateAdd, rerender } from '../lib/ui.js';

export const meta = { key: 'workouts', title: '健身记录', sub: '运动类型 · 时长 · 本周 / 本月汇总' };

const TYPES = ['跑步', '快走', '骑行', '游泳', '力量', '球类', '瑜伽', '其他'];
function list() { return store.load().workouts || []; }

export function mount(root) {
  const t = today();
  const dow = (new Date(t + 'T00:00:00').getDay() + 6) % 7;
  const weekStart = dateAdd(-dow);
  const month = t.slice(0, 7);
  const all = list();
  const thisWeek = all.filter(x => x.date >= weekStart && x.date <= t);
  const thisMonth = all.filter(x => String(x.date || '').slice(0, 7) === month);
  const sumMin = arr => arr.reduce((a, x) => a + (Number(x.minutes) || 0), 0);
  const days = [];
  let max = 1;
  for (let i = 6; i >= 0; i--) {
    const d = dateAdd(-i, t);
    const mins = all.filter(x => x.date === d).reduce((a, x) => a + (Number(x.minutes) || 0), 0);
    max = Math.max(max, mins);
    days.push({ d, mins });
  }
  const rows = all.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  root.innerHTML = `
    <div class='grid grid-4 mb12'>
      <div class='stat'><div class='stat-num'>${thisWeek.length}</div><div class='stat-label'>本周次数</div></div>
      <div class='stat'><div class='stat-num'>${sumMin(thisWeek)}</div><div class='stat-label'>本周分钟</div></div>
      <div class='stat'><div class='stat-num'>${thisMonth.length}</div><div class='stat-label'>本月次数</div></div>
      <div class='stat'><div class='stat-num'>${sumMin(thisMonth)}</div><div class='stat-label'>本月分钟</div></div>
    </div>
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>记一次运动</div><span class='hint'>只记在本机</span></div>
      <div class='grid grid-4'>
        <label class='field'><span>类型</span><select id='wtype'>${TYPES.map(x => `<option value='${x}'>${x}</option>`).join('')}</select></label>
        <label class='field'><span>时长（分钟）</span><input type='number' id='wmin' min='1' max='1440' placeholder='30'></label>
        <label class='field'><span>日期</span><input type='date' id='wdate' value='${t}'></label>
        <label class='field'><span>备注（可选）</span><input type='text' id='wnote' placeholder='5 公里 / 练腿…'></label>
      </div>
      <div class='row mt8'><button class='btn primary' id='wadd'>记录</button></div>
    </div>
    <div class='grid grid-2'>
      <div class='card'>
        <div class='card-head'><div class='card-title'>最近 7 天</div><span class='hint'>每天运动分钟</span></div>
        <div class='wk-chart'>${days.map(x => `<div class='wk-col' title='${x.d} · ${x.mins} 分钟'><div class='wk-bar-wrap'><i class='wk-bar' style='height:${x.mins ? Math.max(6, Math.round(x.mins / max * 100)) : 0}%'></i></div><span class='wk-lbl'>${x.d.slice(5)}</span><span class='hint'>${x.mins || ''}</span></div>`).join('')}</div>
      </div>
      <div class='card'>
        <div class='card-head'><div class='card-title'>记录（${all.length}）</div><span class='hint'>最近在前</span></div>
        ${rows.length ? `<div style='max-height:300px;overflow:auto'>${rows.slice(0, 100).map(x => `<div class='list-item'>
          <span class='tag green'>${esc(x.type || '其他')}</span>
          <div class='grow'><div>${Number(x.minutes) || 0} 分钟${x.note ? ' · ' + esc(x.note) : ''}</div><div class='hint'>${esc(x.date)}</div></div>
          <button class='icon-btn danger' data-wdel='${esc(x.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button>
        </div>`).join('')}</div>` : `<div class='empty'>还没有运动记录</div>`}
      </div>
    </div>
  `;

  const add = () => {
    const minutes = Math.round(Number(root.querySelector('#wmin').value));
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) { toast('请输入 1~1440 分钟的时长', 'warn'); return; }
    const type = root.querySelector('#wtype').value || '其他';
    const date = root.querySelector('#wdate').value || today();
    const note = root.querySelector('#wnote').value.trim();
    store.update(d => {
      d.workouts = d.workouts || [];
      d.workouts.unshift({ id: uid(), date, type, minutes, note, createdAt: new Date().toISOString() });
    });
    toast('已记录', 'ok');
    rerender(() => mount(root));
  };
  root.querySelector('#wadd').addEventListener('click', add);
  root.querySelector('#wmin').addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
  root.querySelectorAll('[data-wdel]').forEach(b => b.addEventListener('click', async () => {
    if (!(await confirmBox('删除运动记录', '确定删除这一条吗？'))) return;
    store.update(d => { d.workouts = (d.workouts || []).filter(x => x.id !== b.dataset.wdel); });
    toast('已删除');
    mount(root);
  }));
}
