import * as store from '../lib/store.js';
import { esc, uid, modal, toast, confirmBox, today, dateAdd, rerender } from '../lib/ui.js';

export const meta = { key: 'flashcards', title: '闪卡', sub: '间隔复习 · 忘了的第二天再来' };

const INTERVALS = [1, 3, 7, 15, 30, 60];
let tab = 'review';
let currentId = null;
let revealed = false;
let viewRoot = null;

function cards() { return store.load().cards || []; }
function dueList() {
  const t = today();
  return cards().filter(c => !c.due || c.due <= t).sort((a, b) => String(a.due || '').localeCompare(String(b.due || '')));
}

function editCard(id, done) {
  const c = id ? cards().find(x => x.id === id) : null;
  const m = modal({
    title: c ? '编辑卡片' : '新建卡片', okText: '保存',
    body: `<label class='field'><span>正面（问题 / 关键词）</span><textarea rows='2' data-f='front' placeholder='例：行政复议的申请期限是多久？'>${esc(c?.front || '')}</textarea></label>
      <label class='field'><span>背面（答案 / 解释）</span><textarea rows='3' data-f='back' placeholder='例：60 日内（法律规定超过 60 日的除外）'>${esc(c?.back || '')}</textarea></label>
      <label class='field'><span>标签（可选）</span><input type='text' data-f='tag' value='${esc(c?.tag || '')}' placeholder='例：法律 / 业务 / 英语'></label>`,
    onOk(body) {
      const front = body.querySelector('[data-f=front]').value.trim();
      const back = body.querySelector('[data-f=back]').value.trim();
      if (!front || !back) { toast('正面和背面都要填', 'warn'); return false; }
      const tag = body.querySelector('[data-f=tag]').value.trim();
      store.update(d => {
        d.cards = d.cards || [];
        if (c) {
          const t = d.cards.find(x => x.id === id);
          if (t) Object.assign(t, { front, back, tag, updatedAt: today() });
        } else {
          d.cards.unshift({ id: uid(), front, back, tag, level: 0, due: today(), reviews: 0, createdAt: today(), updatedAt: today() });
        }
      });
      toast('已保存', 'ok');
      return true;
    },
    done
  });
}

function rate(card, kind) {
  const lv = Math.max(0, Math.min(INTERVALS.length, Number(card.level) || 0));
  let nextLv, days;
  if (kind === 'again') { nextLv = 0; days = 1; }
  else if (kind === 'hard') { nextLv = Math.max(0, lv - 1); days = 1; }
  else { nextLv = Math.min(INTERVALS.length, lv + 1); days = INTERVALS[Math.max(0, nextLv - 1)] || 1; }
  store.update(d => {
    const c = (d.cards || []).find(x => x.id === card.id);
    if (!c) return;
    c.level = nextLv;
    c.due = dateAdd(days);
    c.reviews = (Number(c.reviews) || 0) + 1;
    c.lastReviewedAt = today();
  });
  currentId = null;
  revealed = false;
  if (viewRoot) rerender(() => mount(viewRoot));
  toast(kind === 'again' ? '明天再见' : kind === 'hard' ? '明天再复习一次' : '记住了', 'ok');
}

function reviewHTML(cur, due) {
  if (!cur) {
    const total = cards().length;
    return `<div class='card'><div class='empty'>${total ? '今天要复习的都完成了，明天再来 🎉' : '还没有卡片。点右上角「新卡片」开始，或者先切到「卡片管理」看看。'}</div></div>`;
  }
  return `<div class='card fc-card'>
    <div class='row-between'><span class='tag blue'>${esc(cur.tag || '未分类')}</span><span class='hint'>今天还剩 ${due.length} 张 · 这张已复习 ${Number(cur.reviews) || 0} 次</span></div>
    <div class='fc-face'>${esc(cur.front)}</div>
    ${revealed ? `<div class='fc-back'>${esc(cur.back)}</div>` : `<div class='row mt12'><button class='btn primary' id='freveal'>显示答案</button></div>`}
    ${revealed ? `<div class='row mt12 wrap'><button class='btn sm' data-frate='again'>忘了</button><button class='btn sm' data-frate='hard'>模糊</button><button class='btn sm green' data-frate='good'>记住</button></div>` : ''}
  </div>`;
}

function manageHTML(all) {
  const rows = all.slice().sort((a, b) => String(a.due || '').localeCompare(String(b.due || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  if (!rows.length) return `<div class='card'><div class='empty'>还没有卡片</div></div>`;
  return `<div class='card'>${rows.map(c => {
    const isDue = !c.due || c.due <= today();
    return `<div class='list-item'>
      <div class='grow'><div>${esc(c.front)}</div><div class='hint'>${esc(c.back)}</div></div>
      <span class='tag ${isDue ? 'amber' : ''}'>${isDue ? '该复习' : '下次 ' + esc(c.due)}</span>
      <button class='icon-btn' data-fedit='${esc(c.id)}' title='编辑'><svg viewBox='0 0 24 24'><path d='M4 20h4L19 9l-4-4L4 16z'/></svg></button>
      <button class='icon-btn danger' data-fdel='${esc(c.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button>
    </div>`;
  }).join('')}</div>`;
}

export function mount(root) {
  viewRoot = root;
  const all = cards();
  const due = dueList();
  const cur = due.find(c => c.id === currentId) || due[0] || null;
  if (!cur) { currentId = null; revealed = false; }
  else if (cur.id !== currentId) { currentId = cur.id; revealed = false; }
  const reviewedToday = all.filter(c => c.lastReviewedAt === today()).length;
  root.innerHTML = `
    <div class='row-between mb12 wrap'>
      <div class='row wrap'><span class='hint'>今天待复习 <b>${due.length}</b> 张 · 共有 ${all.length} 张 · 今日已复习 ${reviewedToday} 张</span></div>
      <button class='btn primary' id='fadd'>+ 新卡片</button>
    </div>
    <div class='tabbar'>
      <div class='tab ${tab === 'review' ? 'on' : ''}' data-ftab='review'>复习${due.length ? '（' + due.length + '）' : ''}</div>
      <div class='tab ${tab === 'manage' ? 'on' : ''}' data-ftab='manage'>卡片管理（${all.length}）</div>
    </div>
    ${tab === 'review' ? reviewHTML(cur, due) : manageHTML(all)}
  `;

  root.querySelector('#fadd').addEventListener('click', () => editCard(null, () => mount(root)));
  root.querySelectorAll('[data-ftab]').forEach(el => el.addEventListener('click', () => { tab = el.dataset.ftab; rerender(() => mount(root)); }));
  const rv = root.querySelector('#freveal');
  if (rv) rv.addEventListener('click', () => { revealed = true; mount(root); });
  root.querySelectorAll('[data-frate]').forEach(b => b.addEventListener('click', () => {
    const c = cards().find(x => x.id === currentId);
    if (c) rate(c, b.dataset.frate);
  }));
  root.querySelectorAll('[data-fedit]').forEach(b => b.addEventListener('click', () => editCard(b.dataset.fedit, () => mount(root))));
  root.querySelectorAll('[data-fdel]').forEach(b => b.addEventListener('click', async () => {
    if (!(await confirmBox('删除卡片', '确定删除这张卡片吗？'))) return;
    store.update(d => { d.cards = (d.cards || []).filter(x => x.id !== b.dataset.fdel); });
    if (currentId === b.dataset.fdel) { currentId = null; revealed = false; }
    toast('已删除');
    mount(root);
  }));
}
