import * as store from '../lib/store.js';
import { esc, uid, modal, toast, confirmBox, today, rerender, download } from '../lib/ui.js';

export const meta = { key: 'ledger', title: '记账', sub: '收支 · 分类 · 月汇总 · 只在本机' };

let month = today().slice(0, 7);
const EXP_CATS = ['餐饮', '交通', '购物', '居家', '通讯', '医疗', '学习', '人情', '娱乐', '其他'];
const INC_CATS = ['工资', '奖金', '理财', '报销', '其他'];

function all() { return store.load().ledger || []; }
function money(n) { return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function cur() { return all().filter(x => String(x.date || '').slice(0, 7) === month); }

export function mount(root) {
  const entries = cur().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  let income = 0, expense = 0;
  const cats = {};
  for (const x of entries) {
    const amt = Number(x.amount) || 0;
    if (x.type === 'income') income += amt;
    else { expense += amt; cats[x.category || '其他'] = (cats[x.category || '其他'] || 0) + amt; }
  }
  const catList = Object.entries(cats).sort((a, b) => b[1] - a[1]);
  const budget = Number(store.settings().ledgerBudget) || 0;
  const t = today();

  root.innerHTML = `
    <div class='row-between mb12 wrap'>
      <div class='row wrap grow'><input type='month' id='lmonth' value='${month}' style='width:auto'><span class='hint'>只显示所选月份的收支</span></div>
      <div class='row'><button class='btn sm' id='lbudget'>设置月预算</button><button class='btn sm' id='lcsv'>导出 CSV</button></div>
    </div>
    <div class='grid grid-4 mb12'>
      <div class='stat'><div class='stat-num' style='color:var(--green)'>¥${money(income)}</div><div class='stat-label'>本月收入</div></div>
      <div class='stat'><div class='stat-num' style='color:var(--red)'>¥${money(expense)}</div><div class='stat-label'>本月支出</div></div>
      <div class='stat'><div class='stat-num'>¥${money(income - expense)}</div><div class='stat-label'>本月结余</div></div>
      <div class='stat'><div class='stat-num'>${entries.length}</div><div class='stat-label'>本月笔数</div></div>
    </div>
    ${budget > 0 ? `<div class='card mb12'><div class='row-between mb6'><span class='hint'>月预算 ¥${money(budget)}</span><span class='hint'>${expense > budget ? `<span style='color:var(--red)'>已超出 ¥${money(expense - budget)}</span>` : `还剩 ¥${money(budget - expense)}`}</span></div><div class='progress'><i style='width:${Math.min(100, Math.round(expense / budget * 100))}%;background:${expense > budget ? 'var(--red)' : 'var(--green)'}'></i></div></div>` : ''}
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>记一笔</div><span class='hint'>只记在本机</span></div>
      <div class='grid grid-4'>
        <label class='field'><span>类型</span><select id='ltype'><option value='expense'>支出</option><option value='income'>收入</option></select></label>
        <label class='field'><span>金额（¥）</span><input type='number' id='lamount' min='0' step='0.01' placeholder='0.00'></label>
        <label class='field'><span>分类</span><input type='text' id='lcat' list='lcatList' placeholder='餐饮 / 交通…'><datalist id='lcatList'></datalist></label>
        <label class='field'><span>日期</span><input type='date' id='ldate' value='${t}'></label>
      </div>
      <div class='row mt8 wrap'><input type='text' id='lnote' placeholder='备注（可选）' class='grow' style='min-width:200px'><button class='btn primary' id='ladd'>记一笔</button></div>
    </div>
    <div class='grid grid-2'>
      <div class='card'>
        <div class='card-head'><div class='card-title'>支出分类</div><span class='hint'>${month}</span></div>
        ${catList.length ? catList.map(([k, v]) => {
          const pct = Math.round(v / expense * 100);
          return `<div class='lcat-row'><span class='lcat-name'>${esc(k)}</span><div class='bar'><i style='width:${pct}%'></i></div><span class='lcat-val'>¥${money(v)} · ${pct}%</span></div>`;
        }).join('') : `<div class='empty'>这个月还没有支出</div>`}
      </div>
      <div class='card'>
        <div class='card-head'><div class='card-title'>明细（${entries.length}）</div><span class='hint'>${month}</span></div>
        ${entries.length ? `<div style='max-height:440px;overflow:auto'>${entries.map(x => `<div class='list-item'>
          <span class='tag ${x.type === 'income' ? 'green' : ''}'>${esc(x.category || '其他')}</span>
          <div class='grow'><div>${esc(x.note || (x.type === 'income' ? '收入' : '支出'))}</div><div class='hint'>${esc(x.date)}</div></div>
          <span style='font-weight:500'>${x.type === 'income' ? '+' : '-'}¥${money(x.amount)}</span>
          <button class='icon-btn danger' data-ldel='${esc(x.id)}' title='删除'><svg viewBox='0 0 24 24'><path d='M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13'/></svg></button>
        </div>`).join('')}</div>` : `<div class='empty'>这个月还没有记录，先记一笔吧</div>`}
      </div>
    </div>
  `;

  const lm = root.querySelector('#lmonth');
  lm.addEventListener('change', () => { month = lm.value || month; mount(root); });
  root.querySelector('#lbudget').addEventListener('click', () => {
    modal({
      title: '设置月预算', okText: '保存',
      body: `<label class='field'><span>每月支出预算（¥，填 0 表示不设）</span><input type='number' id='lbv' min='0' step='1' value='${budget || ''}'></label>`,
      onOk(body) {
        const v = Math.max(0, Number(body.querySelector('#lbv').value) || 0);
        store.setSetting('ledgerBudget', v);
        toast(v > 0 ? '月预算已保存' : '已取消月预算', 'ok');
        mount(root);
        return true;
      }
    });
  });
  root.querySelector('#lcsv').addEventListener('click', () => {
    const q = String.fromCharCode(34);
    const cell = c => q + String(c == null ? '' : c).replace(new RegExp(q, 'g'), q + q) + q;
    const rows = [['日期', '类型', '分类', '金额', '备注']].concat(entries.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(x => [x.date, x.type === 'income' ? '收入' : '支出', x.category || '其他', String(Number(x.amount) || 0), x.note || '']));
    const csv = String.fromCharCode(0xfeff) + rows.map(r => r.map(cell).join(',')).join(String.fromCharCode(10));
    download('记账-' + month + '.csv', csv, 'text/csv;charset=utf-8');
    toast('已导出 CSV', 'ok');
  });

  const typeSel = root.querySelector('#ltype');
  const dl = root.querySelector('#lcatList');
  const fillCat = () => {
    const cats = typeSel.value === 'income' ? INC_CATS : EXP_CATS;
    dl.innerHTML = cats.map(c => `<option value='${c}'></option>`).join('');
  };
  typeSel.addEventListener('change', fillCat);
  fillCat();

  const add = () => {
    const type = typeSel.value === 'income' ? 'income' : 'expense';
    const amount = Math.round(Number(root.querySelector('#lamount').value) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) { toast('请输入大于 0 的金额', 'warn'); return; }
    const category = root.querySelector('#lcat').value.trim() || '其他';
    const date = root.querySelector('#ldate').value || today();
    const note = root.querySelector('#lnote').value.trim();
    store.update(d => {
      d.ledger = d.ledger || [];
      d.ledger.unshift({ id: uid(), type, amount, category, date, note, createdAt: new Date().toISOString() });
    });
    toast('已记一笔', 'ok');
    month = String(date).slice(0, 7);
    rerender(() => mount(root));
  };
  root.querySelector('#ladd').addEventListener('click', add);
  root.querySelector('#lnote').addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
  root.querySelector('#lamount').addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
  root.querySelectorAll('[data-ldel]').forEach(b => b.addEventListener('click', async () => {
    if (!(await confirmBox('删除这笔记录', '确定删除这一笔吗？此操作不可撤销。'))) return;
    store.update(d => { d.ledger = (d.ledger || []).filter(x => x.id !== b.dataset.ldel); });
    toast('已删除');
    mount(root);
  }));
}
