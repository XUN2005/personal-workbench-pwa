import * as store from '../lib/store.js';
import { esc, uid, modal, toast, confirmBox, today, dateAdd, rerender } from '../lib/ui.js';

export const meta = { key: 'habits', title: '习惯打卡', sub: '每天一点点 · 连续天数' };

const EMOJIS = ['🏃', '📖', '🧘', '💧', '🌙', '🥗', '✍️', '🧹', '🎯', '☀️', '💪', '🐾'];

function habits() { return store.load().habits || []; }
function isOn(h, date) { return !!(h.log && h.log[date]); }
function streak(h) {
  let n = 0;
  let d = isOn(h, today()) ? today() : dateAdd(-1);
  while (isOn(h, d)) { n++; d = dateAdd(-1, d); }
  return n;
}
function weekCount(h) {
  let n = 0;
  for (let i = 0; i < 7; i++) if (isOn(h, dateAdd(-i))) n++;
  return n;
}

function editHabit(id, done) {
  const h = id ? habits().find(x => x.id === id) : null;
  const m = modal({
    title: h ? '编辑习惯' : '新建习惯', okText: '保存',
    body: `<label class='field'><span>习惯名称</span><input type='text' data-f='name' value='${esc(h?.name || '')}' placeholder='例：早起 / 运动 30 分钟 / 读书 20 页'></label>
      <div class='field'><span>图标</span><div class='row wrap' id='hEmojiRow'>${EMOJIS.map(e => `<button type='button' class='btn sm ${(h?.emoji || '🎯') === e ? 'primary' : ''}' data-emoji='${e}'>${e}</button>`).join('')}</div></div>
      <label class='field'><span>备注（可选）</span><input type='text' data-f='note' value='${esc(h?.note || '')}'></label>`,
    onOk(body) {
      const name = body.querySelector('[data-f=name]').value.trim();
      if (!name) { toast('请填写习惯名称', 'warn'); return false; }
      const picked = body.querySelector('#hEmojiRow .btn.primary');
      const emoji = picked ? picked.dataset.emoji : '🎯';
      const note = body.querySelector('[data-f=note]').value.trim();
      store.update(d => {
        d.habits = d.habits || [];
        if (h) {
          const t = d.habits.find(x => x.id === id);
          if (t) Object.assign(t, { name, emoji, note });
        } else {
          d.habits.unshift({ id: uid(), name, emoji, note, log: {}, createdAt: today() });
        }
      });
      toast('已保存', 'ok');
      return true;
    },
    done
  });
  m.body.addEventListener('click', e => {
    const b = e.target.closest('[data-emoji]');
    if (!b) return;
    m.body.querySelectorAll('[data-emoji]').forEach(x => x.classList.toggle('primary', x === b));
  });
}

export function mount(root) {
  const list = habits();
  const t = today();
  const doneToday = list.filter(h => isOn(h, t)).length;
  root.innerHTML = `
    <div class='row-between mb12 wrap'>
      <div class='row wrap grow'><span class='hint'>${t} · 今日已打卡 <b>${doneToday}</b> / ${list.length}</span></div>
      <button class='btn primary' id='hadd'>+ 新建习惯</button>
    </div>
    ${list.length ? `<div class='grid grid-cards'>${list.map(h => {
      const cells = [];
      for (let i = 27; i >= 0; i--) {
        const d = dateAdd(-i, t);
        cells.push(`<button type='button' class='habit-cell ${isOn(h, d) ? 'on' : ''} ${d === t ? 'today' : ''}' data-hcell='${esc(h.id)}' data-date='${d}' title='${d}（点击补卡 / 取消）'></button>`);
      }
      const st = streak(h);
      return `<div class='card'>
        <div class='row-between'>
          <div class='row'><span class='habit-emoji'>${esc(h.emoji || '🎯')}</span>
            <div><div class='card-title'>${esc(h.name)}</div>
              <div class='hint'>${h.note ? esc(h.note) + ' · ' : ''}连续 ${st} 天 · 近 7 天 ${weekCount(h)} 次</div></div>
          </div>
          <span class='row'>
            <button class='icon-btn' data-hedit='${esc(h.id)}' title='编辑'><svg viewBox='0 0 24 24'><path d='M4 20h4L19 9l-4-4L4 16z'/></svg></button>
            <button class='icon-btn danger' data-hdel='${esc(h.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button>
          </span>
        </div>
        <div class='row mt12'>
          <button class='btn ${isOn(h, t) ? 'green' : 'primary'}' data-htoggle='${esc(h.id)}'>${isOn(h, t) ? '✓ 今日已打卡' : '今日打卡'}</button>
          <span class='hint'>${st ? '保持住' : '今天开始'}</span>
        </div>
        <div class='habit-grid mt12' title='最近 4 周（点格子补卡）'>${cells.join('')}</div>
      </div>`;
    }).join('')}</div>` : `<div class='card'><div class='empty'>还没有习惯。点右上角「新建习惯」，比如早起、运动、读书。</div></div>`}
  `;

  root.querySelector('#hadd').addEventListener('click', () => editHabit(null, () => mount(root)));
  root.querySelectorAll('[data-hedit]').forEach(b => b.addEventListener('click', () => editHabit(b.dataset.hedit, () => mount(root))));
  root.querySelectorAll('[data-hdel]').forEach(b => b.addEventListener('click', async () => {
    const h = habits().find(x => x.id === b.dataset.hdel);
    if (!h) return;
    if (!(await confirmBox('删除习惯', `删除「${h.name}」及其全部打卡记录？`))) return;
    store.update(d => { d.habits = (d.habits || []).filter(x => x.id !== h.id); });
    toast('已删除');
    mount(root);
  }));
  const toggle = (hid, date) => {
    store.update(d => {
      const h = (d.habits || []).find(x => x.id === hid);
      if (!h) return;
      h.log = h.log || {};
      if (h.log[date]) delete h.log[date]; else h.log[date] = true;
    });
    rerender(() => mount(root));
  };
  root.querySelectorAll('[data-htoggle]').forEach(b => b.addEventListener('click', () => toggle(b.dataset.htoggle, today())));
  root.querySelectorAll('[data-hcell]').forEach(b => b.addEventListener('click', () => toggle(b.dataset.hcell, b.dataset.date)));
}
