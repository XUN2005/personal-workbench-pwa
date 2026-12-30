import * as store from './lib/store.js';
import * as H from './lib/health.js';
import * as fsa from './lib/fsa.js';
import * as mdmod from './lib/md.js';
import * as M from './lib/model.js';
import { $, esc, modal, toast, download, today, closeAllModals } from './lib/ui.js';

import * as home from './views/home.js';
import * as vault from './views/vault.js';
import * as tasks from './views/tasks.js';
import * as study from './views/study.js';
import * as materials from './views/materials.js';
import * as notes from './views/notes.js';
import * as jots from './views/jots.js';
import * as health from './views/health.js';
import * as system from './views/system.js';
import * as ai from './lib/aibridge.js';
import * as autobackup from './lib/autobackup.js';
import * as journal from './lib/journal.js';
import * as reminder from './lib/reminder.js';
import * as applock from './lib/applock.js';
import * as shutdown from './lib/shutdown.js';
import * as quickcapture from './lib/quickcapture.js';

import * as stats from './views/stats.js';
import * as habits from './views/habits.js';
import * as mood from './views/mood.js';
import * as ledger from './views/ledger.js';
import * as books from './views/books.js';
import * as workouts from './views/workouts.js';
import * as flashcards from './views/flashcards.js';
import * as graph from './views/graph.js';

import * as hub from './views/hub.js';
import * as files from './views/files.js';
import * as sync from './views/sync.js';
import * as templates from './views/templates.js';

const views = { home, vault, tasks, study, notes, jots, health, stats, system, habits, mood, ledger, books, workouts, flashcards, graph, materials , hub, files, sync, templates };
const SENSITIVE = ['vault', 'health', 'jots', 'mood', 'ledger'];

/* 搜索框空着时先给几个常用入口：比让人对着空白框想关键词快得多 */
const QUICK = [
  { kind: '入口', title: '看今天要做什么', path: '任务管理', go: '#/tasks' },
  { kind: '入口', title: '开始今日收尾', path: '花 5 分钟清空脑子', act: 'shutdown' },
  { kind: '入口', title: '快速记录', path: '随手记 / 加任务（Ctrl+Shift+Space）', act: 'quick' },
  { kind: '入口', title: '记一条随手记', path: '回车即存', go: '#/jots', sensitive: true },
  { kind: '入口', title: '打开学习笔记', path: '笔记库', go: '#/notes' },
  { kind: '入口', title: '看完成情况统计', path: '数据统计', go: '#/stats' },
  { kind: '入口', title: '备份与导出', path: '系统设置', go: '#/system' },
  { kind: '入口', title: '看键盘快捷键', path: '按 ? 也能打开', act: 'shortcuts' },
];

let currentKey = null;

async function route() {
  let key = (location.hash.replace(/^#\//, '') || 'home').split('?')[0];
  if (store.settings().privacy && SENSITIVE.includes(key)) { location.hash = '#/home'; return; }
  // 切页先关掉所有弹窗：否则「新建项目」这类弹窗会浮在新页面上，
  // 点保存时还会把旧页面的内容画进新页面的 #view
  closeAllModals();
  const view = views[key] || home;
  currentKey = key;

  document.querySelectorAll('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.key === key));
  $('#pageTitle').textContent = view.meta.title;
  $('#pageSub').textContent = view.meta.sub || '';

  const root = $('#view');
  try {
    await view.mount(root);
  } catch (err) {
    console.error(err);
    root.innerHTML = `<div class="card"><div class="card-title">这个页面出了点问题</div>
      <div class="hint mt6">${esc(err.message || String(err))}</div></div>`;
  }
  updateTraySummary();
}

/* 托盘提示文字：桌面版才有；浏览器里静默跳过 */
function updateTraySummary() {
  const d = window.workbenchDesktop;
  if (!d || !d.setTraySummary) return;
  try {
    const t = today();
    const focus = M.focusOn(t);
    const done = focus.filter(x => M.isDone(x.task, t)).length;
    const due = M.dueToday().length;
    const text = store.settings().privacy
      ? `今日待办 ${due} 项`
      : `今日三件事 ${done}/${focus.length} · 待办 ${due} 项`;
    d.setTraySummary(text);
  } catch { /* 托盘不可用不影响页面 */ }
}

function refresh() { route(); }

/* 顶部「隐私模式」快捷按钮：一键隐藏密码 / 健康 / 随手记 / 心情 / 记账 */
function togglePrivacy() {
  const next = !store.settings().privacy;
  store.setSetting('privacy', next);
  document.body.classList.toggle('privacy-on', next);
  if (next) window.dispatchEvent(new Event('wb:privacy-on'));
  const key = (location.hash.replace(/^#\//, '') || 'home').split('?')[0];
  if (next && SENSITIVE.includes(key)) location.hash = '#/home';
  else route();
  toast(next ? '隐私模式已开启：敏感模块已隐藏' : '隐私模式已关闭', 'ok');
}

/* 第一次打开（或新配置）时的保密提醒 */
function securityNotice() {
  if (store.settings().securityAck) return;
  modal({
    title: '使用前请留意', okText: '我已了解，继续使用', cancelText: '关闭',
    body: `<div class="hint mb8">这是一个只保存在本机的个人辅助工具，<b>不会联网、不会上传</b>。</div>
      <div class="hint mb8">请不要在本工具里存放<b>涉密文件、国家秘密、工作秘密或不宜公开的敏感信息</b>；台账、报告等只是个人备忘，不作为正式台账或办文依据。</div>
      <div class="hint">请遵守所在单位的计算机与保密管理规定；离开电脑时可用「隐私模式」或「锁屏 PIN」。</div>`,
    onOk() { store.setSetting('securityAck', true); return true; }
  });
}

/* 快捷键帮助：手离开键盘久了会忘，按 ? 随时查 */
function shortcutsModal() {
  const rows = [
    ['Ctrl + K', '全局搜索（任务 / 笔记 / 密码 / Skill）'],
    ['Ctrl + Shift + Space', '快速记录（桌面版全局可用，不用打开主窗口；浏览器里在工作台页面内可用）'],
    ['Alt + 1…9', '跳到侧栏第 1~9 项'],
    ['Alt + 0', '跳到第 10 项（系统设置）'],
    ['Ctrl + S', '笔记编辑时保存到磁盘'],
    ['Ctrl + F', '笔记页内查找（回车下一个，Shift+回车上一个）'],
    ['Ctrl + B / I / H', '笔记编辑：加粗 / 斜体 / 标题'],
    ['Ctrl + E / Ctrl + L', '笔记编辑：行内代码 / 链接'],
    ['Tab / Shift + Tab', '笔记缩进 / 反缩进'],
    ['Esc', '关掉最上层弹窗；密码搜索框里清空关键词'],
    ['?', '打开这份帮助'],
  ];
  modal({
    title: '键盘快捷键', wide: true, okText: '知道了', cancelText: '关闭',
    body: `<div class="hint mb12">在输入框里按这些键仍是正常输入，只有焦点不在输入框时才会触发。</div>
      ${rows.map(([k, d]) => `<div class="row-between" style="padding:6px 0;border-bottom:1px dashed var(--border)">
        <code>${esc(k)}</code><span class="hint">${esc(d)}</span>
      </div>`).join('')}`
  });
}

function backupModal() {
  modal({
    title: '备份与导出', okText: '导出全量 JSON',
    body: `
      <div class="hint mb12">所有模块的数据都在这一个文件里。笔记本体在你自己选的文件夹里，不打包进来（因为那才是唯一真源）。</div>
      <div class="grid grid-3 mb12">
        <div class="stat"><div class="stat-num">${store.vaultCount()}</div><div class="stat-label">账号密码（加密）</div></div>
        <div class="stat"><div class="stat-num">${store.load().projects.length}</div><div class="stat-label">项目</div></div>
        <div class="stat"><div class="stat-num">${(store.load().templates || []).length + (store.load().snippets || []).length}</div><div class="stat-label">模板 / 素材</div></div>
      </div>
      <label class="field"><span>恢复：把以前导出的 JSON 整段粘进来（会覆盖当前数据）</span>
        <textarea rows="4" id="impJson" placeholder='{"__app":"personal-workbench", ...}'></textarea></label>
      <div class="hint">提示：密码库在 JSON 里是<b>加密后的密文</b>（需要主密码才能解开）；其它数据仍然是明文，别随手丢到网盘或聊天里。</div>`,
    onOk(body) {
      const t = body.querySelector('#impJson').value.trim();
      if (t) {
        try {
          store.importAll(t);
          toast('数据已恢复', 'ok');
          // 恢复后整页刷新：清掉密码库解锁状态等模块内存里的旧数据
          setTimeout(() => location.reload(), 200);
          return true;
        } catch (e) {
          toast('JSON 解析失败：' + e.message, 'warn');
          return false;
        }
      }
      download(`工作台备份-${today()}.json`, store.exportAll(), 'application/json;charset=utf-8');
      toast('已导出备份文件', 'ok');
      return true;
    }
  });
}

async function buildIndex() {
  const items = [];
  const d = store.load();
  // 隐私模式下敏感页进不去，索引里也不能出现它们的标题
  const hide = !!store.settings().privacy;
  // 密码库已加密，锁定状态下搜索索引里不出现任何账号 / 标题（解锁后也不进全局索引）
  d.projects.forEach(p => {
    // 项目本身也进索引：搜项目名时不该只搜到它下面的任务
    const ts = p.tasks || [];
    items.push({
      kind: '项目', title: p.name,
      path: `${ts.filter(t => M.isDone(t)).length}/${ts.length} 完成${p.owner ? ' · ' + p.owner : ''}`,
      go: '#/tasks'
    });
    ts.forEach(t => items.push({ kind: '任务', title: t.title, path: (p.name || '') + (t.due ? ' · ' + t.due : ''), go: '#/tasks' }));
  });
  d.study.forEach(s => items.push({ kind: '学习', title: s.name, path: s.deadline || '', go: '#/study' }));
  (d.templates || []).forEach(t => items.push({ kind: '模板', title: t.name, path: t.kind || '公文模板', go: '#/materials' }));
  (d.snippets || []).forEach(s => items.push({ kind: '素材', title: s.title, path: (s.tags || []).join(' '), go: '#/materials' }));
  (d.worklog || []).forEach(w => items.push({ kind: '留痕', title: w.title, path: (w.kind || '') + ' · ' + (w.date || ''), go: '#/materials' }));
  if (!hide) d.jots.forEach(j => items.push({ kind: '随手记', title: String(j.text || '').slice(0, 40), path: (j.tags || []).join(' '), go: '#/jots' }));
  if (!hide) {
    const jr = journal.all();
    Object.keys(jr).forEach(k => {
      const e = jr[k] || {};
      const title = String(e.note || e.mood || '').slice(0, 40);
      if (title) items.push({ kind: '收尾', title, path: k, go: '#/home' });
    });
  }
  for (const slot of ['work', 'know']) {
    const label = slot === 'work' ? '流程笔记' : '知识笔记';
    const cache = store.notesSlotUI(slot).textCache || {};
    if (fsa.supported() && await fsa.restoreDir(slot, { silent: true })) {
      for (const f of await fsa.listFiles(slot)) {
        items.push({
          kind: label, title: f.name.replace(/\.md$/i, ''), path: f.path, go: '#/notes', slot,
          body: ((cache[f.path] && cache[f.path].t) || '').toLowerCase()   // 打开过的笔记才能搜正文
        });
      }
    } else {
      (d.notesDocs || []).filter(n => (n.slot || 'work') === slot).forEach(n => {
        items.push({
          kind: label, title: n.name, path: '内置', go: '#/notes', slot,
          body: String(n.content || '').toLowerCase().slice(0, 20000)
        });
      });
    }
  }
  return items;
}

let recentQueries = [];   // 最近搜过的词（最多 5 个，存在设置里）
let indexCache = null;      // 上次建好的搜索索引：先秒开，再后台重建

function openPalette() {
  const box = $('#palette');
  box.hidden = false;
  const input = $('#paletteInput');
  const list = $('#paletteList');
  input.value = '';
  input.focus();
  let index = [];
  let rows = [];
  let cur = 0;
  // 隐私模式下别把「随手记」这个入口摆出来——点进去也会被弹回首页
  const quick = store.settings().privacy ? QUICK.filter(i => !i.sensitive) : QUICK;
  recentQueries = store.settings().recentSearch || [];
  const rememberQuery = q => {
    const t = String(q || '').trim();
    if (!t) return;
    recentQueries = [t, ...recentQueries.filter(x => x !== t)].slice(0, 5);
    store.setSetting('recentSearch', recentQueries);
  };

  if (indexCache) { index = indexCache; paint(''); }
  buildIndex().then(items => {
    index = items;
    indexCache = items;
    paint(input.value);          // 重建完再按当前关键词刷一次
  }).catch(() => {
    // 笔记文件夹权限失效 / 句柄丢了时 listFiles 会抛：说一声，别让面板空着让人以为没数据
    if (!index.length) list.innerHTML = '<div class="empty">索引没建起来（多半是笔记文件夹权限失效），刷新后再试</div>';
  });

  function paint(q) {
    const hay = q.toLowerCase();
    const recentBox = $('#paletteRecent');
    if (!hay && recentQueries.length) {
      recentBox.hidden = false;
      recentBox.innerHTML = '<span class="hint">最近搜过：</span>' + recentQueries.map(t => `<span class="tag" data-recentq="${esc(t)}" style="cursor:pointer">${esc(t)}</span>`).join('');
      recentBox.querySelectorAll('[data-recentq]').forEach(el => el.addEventListener('click', () => {
        input.value = el.dataset.recentq;
        paint(input.value);
        input.focus();
      }));
    } else recentBox.hidden = true;
    const res = hay
      ? index.filter(i => [i.kind, i.title, i.path, i.body || ''].join(' ').toLowerCase().includes(hay)).slice(0, 40)
      : quick;
    rows = res;
    input.placeholder = hay ? `搜索（${res.length} 条匹配）` : '输入关键词搜索，或直接选下面一项';
    if (!res.length) {
      list.innerHTML = `<div class="empty">没有匹配项
        <div class="hint mt6">换个短一点的关键词试试：任务标题、笔记名、项目名、标签、Skill 名都能搜到。</div>
      </div>`;
      return;
    }
    cur = 0;
    list.innerHTML = res.map((i, n) => `<div class="palette-row ${n === 0 ? 'sel' : ''}" data-n="${n}" data-go="${i.go}" data-slot="${i.slot || ''}">
        <span class="kind">${esc(i.kind)}</span>
        <span class="ptitle">${esc(i.title)}</span>
        <span class="ppath">${esc(i.path)}</span>
      </div>`).join('');
    Array.from(list.children).forEach((el, n) => {
      el.addEventListener('click', () => openResult(n));
      el.addEventListener('mouseenter', () => { cur = n; mark(); });
    });
  }

  /* 回车和点击走同一条路径：笔记类结果要带上 pendingOpen，落地才会打开那一篇 */
  function openResult(n) {
    const i = rows[n];
    if (!i) return;
    rememberQuery(input.value);
    if (i.act === 'shortcuts') { close(); shortcutsModal(); return; }
    if (i.act === 'shutdown') { close(); shutdown.openShutdown(() => route()); return; }
    if (i.act === 'quick') { close(); quickcapture.openQuickCapture(() => route()); return; }
    if (i.slot) {
      store.setSetting('notesSlot', i.slot);
      if (String(i.kind).slice(-2) === '笔记') {
        store.update(d => { d.notesUI.pendingOpen = { slot: i.slot, note: i.path, section: '' }; });
      }
    }
    if (location.hash === i.go) window.dispatchEvent(new Event('hashchange'));
    else location.hash = i.go;
    close();
  }

  function mark() {
    Array.from(list.children).forEach((el, n) => el.classList.toggle('sel', n === cur));
    if (list.children[cur]) list.children[cur].scrollIntoView({ block: 'nearest' });
  }

  function close() { box.hidden = true; }
  box._close = close;

  input.oninput = () => paint(input.value);
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); cur = Math.min(cur + 1, list.children.length - 1); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(cur - 1, 0); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); openResult(cur); }
    else if (e.key === 'Escape') close();
    else if (e.key === 'End') { e.preventDefault(); cur = Math.max(0, list.children.length - 1); mark(); }
    else if (e.key === 'Home') { e.preventDefault(); cur = 0; mark(); }
  };
  $('#paletteMask').onclick = close;
  box._once = true;
}

function boot() {
  const st = store.settings();
  const tid = system.applyTheme(system.effectiveTheme());
  system.applyAccent(st.accent, tid);
  system.watchSystemTheme();          // 跟随系统模式：系统切深浅色时自动换主题
  document.body.classList.toggle('privacy-on', !!st.privacy);
  ai.registerRoots().catch(() => {});  // 异步告知本地服务信任根目录，用于后续一键用 Cursor / VSCode 打开
  autobackup.setup();                  // 数据变动后自动备份到「中间文件目录/备份/json/」
  if (location.hash === '') location.hash = '#/home';
  H.ensureDefaults();
  H.start();
  reminder.start();                  // 到点提醒收尾 / 待办（桌面版弹系统通知）
  applock.init();                    // 空闲自动锁定 + PIN

  // 快捷记录窗口等其它窗口改了本地数据：丢掉缓存；首页没人编辑时自动刷新
  window.addEventListener('storage', e => {
    if (e.key !== 'wb.data.v1') return;
    store.reload();
    const modalOpen = !!document.querySelector('#modalWrap .modal-mask');
    if (currentKey === 'home' && !modalOpen) route();
    else updateTraySummary();
  });
  let trayTimer = null;
  window.addEventListener('wb:saved', () => {
    clearTimeout(trayTimer);
    trayTimer = setTimeout(updateTraySummary, 400);
  });

  window.addEventListener('hashchange', route);
  window.addEventListener('wb:refresh', () => { if (currentKey === 'health' || currentKey === 'home') route(); });

  // Alt+1..9 直达侧栏前 9 项，Alt+0 打第 10 项（加了「数据统计」之后 9 个位置不够用了）
  document.addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    // 弹窗里正在填表时别跳页：切页会关掉弹窗，输入的内容全丢
    if (document.querySelector('#modalWrap .modal-mask')) return;
    const n = Number(e.key);
    if (!Number.isInteger(n) || n < 0 || n > 9) return;
    const item = [...document.querySelectorAll('.nav-item')][n === 0 ? 9 : n - 1];
    if (!item || !item.dataset.key) return;
    e.preventDefault();
    location.hash = '#/' + item.dataset.key;
  });

  // 本地存储写满时只提醒一次，别刷屏
  let storageWarned = false;
  window.addEventListener('wb:storage-error', () => {
    if (storageWarned) return;
    storageWarned = true;
    toast('本地存储写满了，最近的改动可能没存上。先去「备份与导出」导一份，再清掉不用的旧数据。', 'warn', 6000);
  });
  $('#searchTrigger').addEventListener('click', openPalette);
  const pvBtn = $('#privacyToggle');
  if (pvBtn) pvBtn.addEventListener('click', togglePrivacy);
  $('#backupBtn').addEventListener('click', backupModal);
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.shiftKey) {
      e.preventDefault();
      const pal = document.querySelector('#palette');
      if (pal && !pal.hidden && pal._close) pal._close(); else openPalette();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      const inEditor = document.querySelector('#mdCode');
      if (!inEditor) e.preventDefault();
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'Space' || e.key === ' ')) {
      if (window.workbenchDesktop) return;            // 桌面版由全局快捷键呼出独立小窗
      if (document.querySelector('#modalWrap .modal-mask')) return;
      e.preventDefault();
      const pal = document.querySelector('#palette');
      if (pal && !pal.hidden && pal._close) pal._close();
      quickcapture.openQuickCapture(() => { if (currentKey) route(); });
    }
  });

  // ? 打开快捷键帮助：正在输入框里打字、或搜索面板开着时不抢
  document.addEventListener('keydown', e => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.repeat) return;                                             // 按住 ? 不要叠出十几层弹窗
    if (document.querySelector('#modalWrap .modal-mask')) return;      // 已经有弹窗时不再叠
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    const pal = document.querySelector('#palette');
    if (pal && !pal.hidden) return;
    e.preventDefault();
    shortcutsModal();
  });

  route();
  securityNotice();
}

boot();
