import * as store from '../lib/store.js';
import * as journal from '../lib/journal.js';
import { esc, toast, confirmBox, today, dateAdd, rerender } from '../lib/ui.js';

export const meta = { key: 'mood', title: '心情日记', sub: '每天一句 · 给情绪留个位置' };

let selDate = today();

export function mount(root) {
  const t = today();
  if (selDate > t) selDate = t;
  const all = journal.all();
  const e = journal.get(selDate) || {};
  const list = Object.keys(all).filter(d => { const x = all[d]; return x && (x.mood || x.note); }).sort().reverse();
  const strip = [];
  for (let i = 29; i >= 0; i--) {
    const d = dateAdd(-i, t);
    const x = all[d];
    const has = x && (x.mood || x.note);
    const em = x ? journal.moodEmoji(x.mood) : '';
    strip.push(`<button type='button' class='mood-day ${has ? 'has' : ''} ${d === selDate ? 'sel' : ''} ${d === t ? 'today' : ''}' data-mday='${d}' title='${d}${x && x.mood ? ' · ' + esc(x.mood) : ''}'><span class='mood-dot'>${em || (has ? '·' : '')}</span><span class='mood-dd'>${Number(d.slice(8))}</span></button>`);
  }
  const counts = {};
  for (const m of journal.MOODS) counts[m.v] = 0;
  let total = 0;
  for (let i = 0; i < 30; i++) { const x = all[dateAdd(-i, t)]; if (x && x.mood && counts[x.mood] !== undefined) { counts[x.mood]++; total++; } }
  const moodTags = journal.MOODS.filter(m => counts[m.v]).map(m => `<span class='tag' style='margin:2px 4px 2px 0'>${m.e} ${esc(m.v)} · ${counts[m.v]}</span>`).join('');

  root.innerHTML = `
    <div class='card mb12'>
      <div class='card-head'>
        <div class='row wrap'><div class='card-title'>这一天的心情</div><span class='hint'>点下面 30 天里的任意一天也能编辑</span></div>
        <div class='row'><input type='date' id='mdate' value='${selDate}' max='${t}' style='width:auto'><button class='btn sm' id='mtoday'>回到今天</button></div>
      </div>
      <div class='hint mb8'>正在记录：<b>${selDate}</b>${selDate === t ? '（今天）' : ''}</div>
      <div class='row wrap' style='gap:6px'>${journal.MOODS.map(m => `<button type='button' class='btn sm ${e.mood === m.v ? 'primary' : ''}' data-mmood='${esc(m.v)}'>${m.e} ${esc(m.v)}</button>`).join('')}</div>
      <label class='field mt12'><span>一句话（今天发生的事 / 感受 / 学到的东西）</span><textarea rows='3' id='mnote' placeholder='写一句就够，不用有压力'>${esc(e.note || '')}</textarea></label>
      <div class='row mt8'><button class='btn primary' id='msave'>保存这一天的记录</button><span class='hint'>${e.shutdownAt ? '这天在收尾时记过' : ''}</span></div>
    </div>
    <div class='grid grid-2'>
      <div class='card'>
        <div class='card-head'><div class='card-title'>近 30 天</div><span class='hint'>点一天切换编辑</span></div>
        <div class='mood-strip'>${strip.join('')}</div>
        <div class='mt12'>${moodTags || '<span class="hint">还没有记录</span>'}${total ? `<span class='hint' style='margin-left:6px'>共 ${total} 天有心情</span>` : ''}</div>
      </div>
      <div class='card'>
        <div class='card-head'><div class='card-title'>日记时间线</div><span class='hint'>${list.length} 条</span></div>
        ${list.length ? `<div style='max-height:420px;overflow:auto'>${list.slice(0, 60).map(d => {
          const x = all[d];
          return `<div class='list-item mood-item ${d === selDate ? 'sel' : ''}' data-mpick='${d}'>
            <span class='mood-dot big'>${journal.moodEmoji(x.mood) || '📝'}</span>
            <div class='grow'><div><b>${d}</b>${x.mood ? ' · ' + esc(x.mood) : ''}</div><div class='hint' style='white-space:pre-wrap'>${esc(x.note || '（只记了心情）')}</div></div>
            <button class='icon-btn danger' data-mdel='${d}' title='删除这天的记录'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button>
          </div>`;
        }).join('')}</div>` : `<div class='empty'>还没有日记。选一个心情，写一句，就开始了。</div>`}
      </div>
    </div>
  `;

  let chosen = e.mood || '';
  root.querySelectorAll('[data-mmood]').forEach(b => b.addEventListener('click', () => {
    chosen = chosen === b.dataset.mmood ? '' : b.dataset.mmood;
    root.querySelectorAll('[data-mmood]').forEach(x => x.classList.toggle('primary', x.dataset.mmood === chosen));
  }));
  root.querySelector('#msave').addEventListener('click', () => {
    const note = root.querySelector('#mnote').value.trim();
    if (!chosen && !note) { toast('选个心情或写一句再保存', 'warn'); return; }
    journal.set(selDate, { mood: chosen, note, diaryAt: new Date().toISOString() });
    toast('已保存', 'ok');
    rerender(() => mount(root));
  });
  const md = root.querySelector('#mdate');
  md.addEventListener('change', () => { selDate = md.value || today(); mount(root); });
  root.querySelector('#mtoday').addEventListener('click', () => { selDate = today(); mount(root); });
  root.querySelectorAll('[data-mday]').forEach(b => b.addEventListener('click', () => { selDate = b.dataset.mday; rerender(() => mount(root)); }));
  root.querySelectorAll('[data-mpick]').forEach(el => el.addEventListener('click', ev => {
    if (ev.target.closest('[data-mdel]')) return;
    selDate = el.dataset.mpick;
    rerender(() => mount(root));
  }));
  root.querySelectorAll('[data-mdel]').forEach(b => b.addEventListener('click', async ev => {
    ev.stopPropagation();
    const d = b.dataset.mdel;
    if (!(await confirmBox('删除这天的记录', `删除 ${d} 的心情与一句话？（也会从收尾记录里去掉）`))) return;
    store.update(dd => { if (dd.journal) delete dd.journal[d]; });
    toast('已删除');
    if (selDate === d) selDate = today();
    mount(root);
  }));
}
