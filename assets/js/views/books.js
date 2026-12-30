import * as store from '../lib/store.js';
import { esc, uid, modal, toast, confirmBox, today, rerender } from '../lib/ui.js';

export const meta = { key: 'books', title: '读书计划', sub: '想读 · 在读 · 已读' };

const STATUS = { wish: '想读', reading: '在读', paused: '搁置', done: '已读' };
const ORDER = { reading: 0, wish: 1, paused: 2, done: 3 };
let filter = 'all';

function books() { return store.load().books || []; }
function stars(n) { const r = Math.max(0, Math.min(5, Math.round(Number(n) || 0))); return r ? '★'.repeat(r) + '☆'.repeat(5 - r) : ''; }

function editBook(id, done) {
  const b = id ? books().find(x => x.id === id) : null;
  modal({
    title: b ? '编辑书目' : '添加一本书', okText: '保存',
    body: `<label class='field'><span>书名</span><input type='text' data-f='title' value='${esc(b?.title || '')}'></label>
      <div class='grid grid-2'>
        <label class='field'><span>作者</span><input type='text' data-f='author' value='${esc(b?.author || '')}'></label>
        <label class='field'><span>状态</span><select data-f='status'>
          ${Object.keys(STATUS).map(k => `<option value='${k}' ${(b?.status || 'wish') === k ? 'selected' : ''}>${STATUS[k]}</option>`).join('')}
        </select></label>
      </div>
      <div class='grid grid-3'>
        <label class='field'><span>总页数（可空）</span><input type='number' min='0' data-f='total' value='${esc(b?.totalPages || '')}'></label>
        <label class='field'><span>当前页</span><input type='number' min='0' data-f='cur' value='${esc(b?.currentPage || '')}'></label>
        <label class='field'><span>评分</span><select data-f='rating'>
          ${[0, 1, 2, 3, 4, 5].map(n => `<option value='${n}' ${Number(b?.rating || 0) === n ? 'selected' : ''}>${n ? '★'.repeat(n) : '未评'}</option>`).join('')}
        </select></label>
      </div>
      <label class='field'><span>短评 / 摘抄（可选）</span><textarea rows='2' data-f='note'>${esc(b?.note || '')}</textarea></label>`,
    onOk(body) {
      const title = body.querySelector('[data-f=title]').value.trim();
      if (!title) { toast('请填写书名', 'warn'); return false; }
      const author = body.querySelector('[data-f=author]').value.trim();
      const status = body.querySelector('[data-f=status]').value;
      const totalPages = Math.max(0, Math.floor(Number(body.querySelector('[data-f=total]').value) || 0));
      let currentPage = Math.max(0, Math.floor(Number(body.querySelector('[data-f=cur]').value) || 0));
      if (totalPages && currentPage > totalPages) currentPage = totalPages;
      const rating = Math.max(0, Math.min(5, Math.floor(Number(body.querySelector('[data-f=rating]').value) || 0)));
      const note = body.querySelector('[data-f=note]').value.trim();
      store.update(d => {
        d.books = d.books || [];
        if (b) {
          const t = d.books.find(x => x.id === id);
          if (!t) return;
          Object.assign(t, { title, author, status, totalPages, currentPage, rating, note, updatedAt: today() });
          if (status === 'done' && !t.finishedAt) t.finishedAt = today();
          if (status !== 'done') t.finishedAt = '';
          if (status === 'reading' && !t.startedAt) t.startedAt = today();
        } else {
          d.books.unshift({ id: uid(), title, author, status, totalPages, currentPage, rating, note, startedAt: status === 'reading' ? today() : '', finishedAt: status === 'done' ? today() : '', createdAt: today(), updatedAt: today() });
        }
      });
      toast('已保存', 'ok');
      return true;
    },
    done
  });
}

export function mount(root) {
  const list = books();
  const counts = { all: list.length, wish: 0, reading: 0, done: 0, paused: 0 };
  for (const b of list) { const s = STATUS[b.status] ? b.status : 'wish'; counts[s]++; }
  const shown = list.filter(b => filter === 'all' || (STATUS[b.status] ? b.status : 'wish') === filter)
    .sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  root.innerHTML = `
    <div class='row-between mb12 wrap'>
      <div class='row wrap'><span class='hint'>共 ${list.length} 本 · 已读 ${counts.done} 本 · 在读 ${counts.reading} 本</span></div>
      <button class='btn primary' id='badd'>+ 添加书</button>
    </div>
    <div class='tabbar'>
      <div class='tab ${filter === 'all' ? 'on' : ''}' data-bfilter='all'>全部 ${counts.all}</div>
      ${Object.keys(STATUS).map(k => `<div class='tab ${filter === k ? 'on' : ''}' data-bfilter='${k}'>${STATUS[k]} ${counts[k]}</div>`).join('')}
    </div>
    ${shown.length ? `<div class='grid grid-cards'>${shown.map(b => {
      const total = Number(b.totalPages) || 0, cur = Number(b.currentPage) || 0;
      const pct = total ? Math.min(100, Math.round(cur / total * 100)) : 0;
      const stCls = b.status === 'done' ? 'green' : b.status === 'reading' ? 'blue' : b.status === 'paused' ? 'amber' : '';
      const s = stars(b.rating);
      return `<div class='card'>
        <div class='row-between'><div class='card-title'>${esc(b.title)}</div><span class='tag ${stCls}'>${STATUS[b.status] || '想读'}</span></div>
        <div class='hint'>${esc(b.author || '未填作者')}${s ? ' · ' + s : ''}${b.status === 'done' && b.finishedAt ? ' · 读完于 ' + esc(b.finishedAt) : ''}</div>
        ${total ? `<div class='progress mt12'><i style='width:${pct}%'></i></div><div class='hint mt6'>${cur} / ${total} 页 · ${pct}%</div>` : (cur ? `<div class='hint mt8'>已读到第 ${cur} 页</div>` : '')}
        ${b.note ? `<div class='hint mt8' style='white-space:pre-wrap'>${esc(b.note)}</div>` : ''}
        <div class='row mt12 wrap'>
          ${b.status !== 'done' ? `<button class='btn sm' data-bdone='${esc(b.id)}'>标记读完</button>` : ''}
          <button class='btn sm' data-bedit='${esc(b.id)}'>更新进度 / 编辑</button>
          <button class='icon-btn danger' data-bdel='${esc(b.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button>
        </div>
      </div>`;
    }).join('')}</div>` : `<div class='card'><div class='empty'>${list.length ? '这个状态下没有书' : '还没有书目。点右上角「添加书」开始记录。'}</div></div>`}
  `;

  root.querySelector('#badd').addEventListener('click', () => editBook(null, () => mount(root)));
  root.querySelectorAll('[data-bfilter]').forEach(el => el.addEventListener('click', () => { filter = el.dataset.bfilter; rerender(() => mount(root)); }));
  root.querySelectorAll('[data-bedit]').forEach(b => b.addEventListener('click', () => editBook(b.dataset.bedit, () => mount(root))));
  root.querySelectorAll('[data-bdone]').forEach(b => b.addEventListener('click', () => {
    store.update(d => {
      const t = (d.books || []).find(x => x.id === b.dataset.bdone);
      if (!t) return;
      t.status = 'done'; t.finishedAt = t.finishedAt || today(); t.updatedAt = today();
      if (Number(t.totalPages) > 0) t.currentPage = Number(t.totalPages);
    });
    toast('已标记读完', 'ok');
    rerender(() => mount(root));
  }));
  root.querySelectorAll('[data-bdel]').forEach(b => b.addEventListener('click', async () => {
    const x = books().find(y => y.id === b.dataset.bdel);
    if (!x) return;
    if (!(await confirmBox('删除书目', `删除《${x.title}》？`))) return;
    store.update(d => { d.books = (d.books || []).filter(y => y.id !== x.id); });
    toast('已删除');
    mount(root);
  }));
}
