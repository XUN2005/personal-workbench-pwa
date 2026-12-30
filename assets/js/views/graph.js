import * as store from '../lib/store.js';
import * as fsa from '../lib/fsa.js';
import { esc, toast } from '../lib/ui.js';

export const meta = { key: 'graph', title: '双链图谱', sub: '把笔记之间的 [[双链]] 画出来' };

const SLOT_LABEL = { work: '工作流程笔记', know: '知识笔记' };
let seq = 0;

async function readSlot(slot) {
  const ui = store.notesSlotUI(slot);
  const docs = (store.load().notesDocs || []).filter(d => (d.slot || 'work') === slot);
  const out = [];
  if (ui.source === 'mem') {
    for (const d of docs) out.push({ path: d.name, name: d.name, text: String(d.content || '') });
    return out;
  }
  if (fsa.supported()) {
    let root = null;
    try { root = await fsa.restoreDir(slot, { silent: true }); } catch { root = null; }
    if (root) {
      try {
        let files = await fsa.listFiles(slot);
        if (files.length > 200) files = files.slice(0, 200);
        for (let i = 0; i < files.length; i += 12) {
          const chunk = files.slice(i, i + 12);
          const got = await Promise.all(chunk.map(async f => {
            let text = '';
            try { const r = await fsa.readFile(f.handle); text = String(r.text || ''); } catch { /* 单个文件失败跳过 */ }
            return { path: f.path, name: f.name, text };
          }));
          out.push(...got);
        }
        return out;
      } catch { /* 磁盘读取失败，回退到内置库 */ }
    }
  }
  for (const d of docs) out.push({ path: d.name, name: d.name, text: String(d.content || '') });
  return out;
}

async function collect() {
  const nodes = [];
  const byName = new Map();
  const texts = new Map();
  for (const slot of ['work', 'know']) {
    const list = await readSlot(slot);
    for (const item of list) {
      const base = String(item.name || item.path || '').replace(/\.md$/i, '');
      const node = { key: slot + ':' + item.path, slot, path: item.path, label: base, degree: 0, ghost: false };
      nodes.push(node);
      texts.set(node.key, item.text || '');
      const k = base.toLowerCase();
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(node);
    }
  }
  const edges = [];
  const seen = new Set();
  const ghostMap = new Map();
  const LINK_RE = /\[\[([^\[\]|#]+)(?:[|#][^\[\]]*)?\]\]/g;
  for (const node of nodes) {
    const text = texts.get(node.key) || '';
    LINK_RE.lastIndex = 0;
    let m, count = 0;
    while ((m = LINK_RE.exec(text)) && count < 500) {
      const name = m[1].trim();
      if (!name) continue;
      let target = null;
      const cands = byName.get(name.toLowerCase());
      if (cands && cands.length) target = cands.find(c => c.slot === node.slot) || cands[0];
      else {
        const gk = 'ghost:' + name.toLowerCase();
        target = ghostMap.get(gk);
        if (!target) {
          target = { key: gk, slot: '?', path: '', label: name, degree: 0, ghost: true };
          ghostMap.set(gk, target);
          nodes.push(target);
        }
      }
      if (!target || target.key === node.key) continue;
      const ek = node.key + '>' + target.key;
      if (seen.has(ek)) continue;
      seen.add(ek);
      edges.push([node.key, target.key]);
      node.degree++;
      target.degree++;
      count++;
    }
  }
  return { nodes, edges };
}

function layout(nodes, edges, W, H) {
  const n = nodes.length;
  const pos = new Map();
  if (n <= 40) {
    // 小图用圆环布局：清楚、稳定，不会挤到边上
    const cx = W / 2, cy = H / 2;
    const rx = Math.min(W * 0.36, 330), ry = Math.min(H * 0.34, 200);
    nodes.forEach((nd, i) => {
      if (n === 1) { pos.set(nd.key, { x: cx, y: cy }); return; }
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      pos.set(nd.key, { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    });
    return pos;
  }
  nodes.forEach((nd, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2;
    const r = 120 + Math.min(150, n * 2);
    pos.set(nd.key, { x: W / 2 + Math.cos(a) * r, y: H / 2 + Math.sin(a) * r });
  });
  const k = Math.sqrt((W * H) / n) * 0.5;
  const visible = edges.filter(([a, b]) => pos.has(a) && pos.has(b));
  for (let iter = 0; iter < 140; iter++) {
    const disp = new Map();
    for (const nd of nodes) disp.set(nd.key, { x: 0, y: 0 });
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = nodes[i], b = nodes[j];
        const pa = pos.get(a.key), pb = pos.get(b.key);
        let dx = pa.x - pb.x, dy = pa.y - pb.y;
        let dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const f = (k * k) / dist;
        const ux = dx / dist, uy = dy / dist;
        const da = disp.get(a.key), db = disp.get(b.key);
        da.x += ux * f; da.y += uy * f;
        db.x -= ux * f; db.y -= uy * f;
      }
    }
    for (const [s, t] of visible) {
      const pa = pos.get(s), pb = pos.get(t);
      let dx = pa.x - pb.x, dy = pa.y - pb.y;
      let dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = (dist * dist) / k;
      const ux = dx / dist, uy = dy / dist;
      const ds = disp.get(s), dt = disp.get(t);
      ds.x -= ux * f; ds.y -= uy * f;
      dt.x += ux * f; dt.y += uy * f;
    }
    const temp = Math.max(0.5, 10 * (1 - iter / 140));
    for (const nd of nodes) {
      const p = pos.get(nd.key), d = disp.get(nd.key);
      d.x += (W / 2 - p.x) * 0.02;
      d.y += (H / 2 - p.y) * 0.02;
      const len = Math.sqrt(d.x * d.x + d.y * d.y) || 0.01;
      const step = Math.min(len, temp);
      p.x += (d.x / len) * step;
      p.y += (d.y / len) * step;
      p.x = Math.max(40, Math.min(W - 40, p.x));
      p.y = Math.max(30, Math.min(H - 30, p.y));
    }
  }
  return pos;
}

function draw(root, data) {
  const { nodes, edges } = data;
  const total = nodes.length;
  const isolated = nodes.filter(n => n.degree === 0 && !n.ghost).length;
  const ghosts = nodes.filter(n => n.ghost).length;
  let shownNodes = nodes;
  let note = '';
  if (nodes.length > 80) {
    shownNodes = nodes.filter(n => n.degree > 0);
    note = '节点较多：只显示有链接的 ' + shownNodes.length + ' 篇（另有 ' + (nodes.length - shownNodes.length) + ' 篇孤立 / 未参与链接的笔记未显示）。';
  }
  const shownSet = new Set(shownNodes.map(n => n.key));
  const shownEdges = edges.filter(([a, b]) => shownSet.has(a) && shownSet.has(b));
  const W = 920, H = 560;
  const pos = layout(shownNodes, shownEdges, W, H);
  const slotName = n => n.ghost ? '未创建的笔记' : (SLOT_LABEL[n.slot] || n.slot);
  const rOf = n => Math.max(4.5, Math.min(14, 5 + n.degree * 1.3));
  const color = n => n.ghost ? 'var(--amber)' : n.slot === 'know' ? 'var(--green)' : 'var(--accent)';
  const svg = shownNodes.length ? `<svg viewBox='0 0 ${W} ${H}' class='graph-svg' role='img' aria-label='笔记双链图谱'>
    ${shownEdges.map(([s, t]) => { const a = pos.get(s), b = pos.get(t); return `<line x1='${a.x.toFixed(1)}' y1='${a.y.toFixed(1)}' x2='${b.x.toFixed(1)}' y2='${b.y.toFixed(1)}' stroke='var(--border-2)' stroke-width='1' />`; }).join('')}
    ${shownNodes.map(n => {
      const p = pos.get(n.key); const r = rOf(n);
      return `<g class='gnode ${n.ghost ? 'ghost' : ''}' data-gnode='${esc(n.key)}'><title>${esc(n.label + ' · ' + slotName(n) + (n.ghost ? '' : ' · ' + n.degree + ' 条链接'))}</title><circle cx='${p.x.toFixed(1)}' cy='${p.y.toFixed(1)}' r='${r.toFixed(1)}' fill='${color(n)}' ${n.ghost ? `stroke='var(--amber)' stroke-dasharray='2 2' fill-opacity='0.25'` : ''}/><text x='${p.x.toFixed(1)}' y='${(p.y + r + 12).toFixed(1)}' text-anchor='middle'>${esc(n.label.slice(0, 16))}</text></g>`;
    }).join('')}
  </svg>` : `<div class='card'><div class='empty'>还没有可画的笔记。</div></div>`;
  const slotCounts = { work: nodes.filter(n => n.slot === 'work').length, know: nodes.filter(n => n.slot === 'know').length };
  root.innerHTML = `
    <div class='card mb12'>
      <div class='card-head'><div class='card-title'>笔记关系图</div><span class='hint'>点节点打开对应笔记</span></div>
      <div class='row wrap mb8'>
        <span class='tag blue'>工作流程 ${slotCounts.work}</span>
        <span class='tag green'>知识笔记 ${slotCounts.know}</span>
        <span class='hint'>${edges.length} 条链接 · ${isolated} 篇孤立笔记${ghosts ? ' · ' + ghosts + ' 个未创建的链接' : ''}</span>
      </div>
      ${note ? `<div class='hint mb8'>${esc(note)}</div>` : ''}
      ${svg}
      <div class='hint mt8'>边 = 笔记正文里的 <code>[[双链]]</code>；虚线点是还没创建的笔记名。图谱来自当前两个笔记库（磁盘文件夹或内置库），最多读 200 篇。</div>
    </div>`;
  root.querySelectorAll('[data-gnode]').forEach(el => el.addEventListener('click', () => {
    const key = el.dataset.gnode;
    const node = nodes.find(n => n.key === key);
    if (!node) return;
    if (node.ghost) { toast('「' + node.label + '」还没有对应的笔记，可以先去笔记页新建一篇', 'warn'); return; }
    store.update(d => {
      d.notesUI.pendingOpen = { slot: node.slot, note: node.path, section: '' };
      d.settings.notesSlot = node.slot;
    });
    location.hash = '#/notes';
  }));
}

export async function mount(root) {
  const seqNo = ++seq;
  root.innerHTML = `<div class='card'><div class='empty'>正在读取笔记并计算图谱…</div></div>`;
  let data;
  try { data = await collect(); } catch (e) {
    if (seqNo === seq) root.innerHTML = `<div class='card'><div class='empty'>读取笔记失败：${esc(e.message || String(e))}</div></div>`;
    return;
  }
  const here = () => location.hash.replace(/^#\//, '').split('?')[0] === 'graph';
  if (seqNo !== seq || !here()) return;
  draw(root, data);
}
