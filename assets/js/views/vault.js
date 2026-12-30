import * as store from '../lib/store.js';
import * as vc from '../lib/vaultcrypto.js';
import { esc, uid, modal, toast, confirmBox, copyText, today, rerender } from '../lib/ui.js';

export const meta = { key: 'vault', title: '账号密码', sub: '主密码加密 · 解锁后才能查看' };

let filter = { group: '', q: '' };
let onlyIssue = '';
let unlocked = null;         // 内存里的明文条目；刷新/锁定后清空，不落 localStorage
let sessionPwd = '';         // 本次解锁用的主密码（只留在内存，用来重新加密）
let viewRoot = null;

function items() { return unlocked || []; }

function groups() {
  const s = new Set(items().map(v => v.group || '未分组'));
  return ['全部', ...Array.from(s)];
}

function pwdAge(v) {
  if (!v.pwdChangedAt) return null;
  const raw = String(v.pwdChangedAt);
  const t = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(raw + 'T00:00:00').getTime() : new Date(raw).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

const WEAK_MIN = 8;
const OLD_DAYS = 180;

function weakReason(pwd) {
  const s = String(pwd || '');
  if (!s) return '';
  if (s.length < WEAK_MIN) return '太短';
  if (/^\d+$/.test(s)) return '纯数字';
  if (/^[a-zA-Z]+$/.test(s)) return '纯字母';
  if (new Set(s).size <= 2) return '字符单一';
  return '';
}

function analyze(list) {
  const byPwd = new Map();
  for (const v of list) {
    const p = String(v.password || '');
    if (!p) continue;
    if (!byPwd.has(p)) byPwd.set(p, []);
    byPwd.get(p).push(v.id);
  }
  const dupIds = new Set();
  for (const ids of byPwd.values()) if (ids.length > 1) ids.forEach(id => dupIds.add(id));
  const issues = new Map();
  let weak = 0, dup = 0, old = 0;
  for (const v of list) {
    const arr = [];
    const hasPwd = String(v.password || '').length > 0;
    const w = weakReason(v.password);
    if (w) { arr.push({ text: '弱·' + w, cls: 'red' }); weak++; }
    if (dupIds.has(v.id)) { arr.push({ text: '重复使用', cls: 'red' }); dup++; }
    const age = pwdAge(v);
    if (hasPwd && age !== null && age > OLD_DAYS) { arr.push({ text: age + ' 天未换', cls: 'amber' }); old++; }
    if (arr.length) issues.set(v.id, arr);
  }
  return { issues, weak, dup, old };
}

function genPassword(len = 16) {
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const num = '23456789';
  const sym = '!@#$%^&*-_=+';
  const all = lower + upper + num + sym;
  const rnd = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const arr = [lower[rnd(lower.length)], upper[rnd(upper.length)], num[rnd(num.length)], sym[rnd(sym.length)]];
  while (arr.length < len) arr.push(all[rnd(all.length)]);
  for (let i = arr.length - 1; i > 0; i--) { const j = rnd(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr.join('');
}

function strengthOf(pwd) {
  const s = String(pwd || '');
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter(re => re.test(s)).length;
  const level = s.length >= 16 && kinds >= 3 ? 3 : s.length >= 12 && kinds >= 2 ? 2 : s.length >= 8 && kinds >= 2 ? 1 : 0;
  return [
    { text: '很弱：至少 8 位，并混合大小写、数字、符号', color: 'var(--red)' },
    { text: '一般：再长一点或补上符号会更稳', color: 'var(--amber)' },
    { text: '较强：长度和字符种类都够了', color: 'var(--green)' },
    { text: '很强：16 位以上，四类字符齐全', color: 'var(--green)' }
  ][level];
}

function formHTML(v) {
  v = v || {};
  return `
    <label class="field"><span>标题（账号 / 用途）</span><input type="text" data-f="title" value="${esc(v.title || '')}" placeholder="例：政务邮箱"></label>
    <label class="field"><span>分组</span><input type="text" data-f="group" value="${esc(v.group || '')}" placeholder="例：办公 / 学习 / 生活"></label>
    <div class="grid grid-2">
      <label class="field"><span>账号</span><input type="text" data-f="account" value="${esc(v.account || '')}"></label>
      <label class="field"><span>密码</span>
        <div class="row">
          <input class="grow" type="text" data-f="password" value="${esc(v.password || '')}">
          <button type="button" class="btn sm" data-genpwd="1" title="生成 16 位随机密码">生成</button>
        </div>
        <div class="hint" id="pwdHint"></div>
      </label>
    </div>
    <label class="field"><span>地址 / IP</span><input type="text" data-f="url" value="${esc(v.url || '')}"></label>
    <label class="field"><span>备注</span><textarea rows="2" data-f="note" placeholder="端口、注意事项…">${esc(v.note || '')}</textarea></label>
  `;
}

let presetGroup = '';

/* 把明文数组重新加密写回本地存储；成功后内存里的 unlocked 一起更新 */
async function persist(list) {
  if (!sessionPwd) throw new Error('密码库未解锁');
  const blob = await vc.encryptVault(list, sessionPwd);
  store.update(d => { d.vaultCipher = blob; d.vault = []; });
  unlocked = list;
}

function editEntry(id, done) {
  const list = items();
  const v = id ? list.find(x => x.id === id) : (presetGroup ? { group: presetGroup } : null);
  const m = modal({
    title: v ? '编辑条目' : '新增条目',
    body: formHTML(v),
    okText: '保存',
    onOk(body) {
      const g = f => body.querySelector('[data-f="' + f + '"]').value.trim();
      if (!g('title')) { toast('标题不能为空', 'warn'); return false; }
      const data = { title: g('title'), group: g('group') || '未分组', account: g('account'), password: g('password'), url: g('url'), note: g('note') };
      const target = v ? list.find(x => x.id === id) : null;
      if (target) {
        const pwdChanged = String(target.password || '') !== data.password;
        Object.assign(target, data, { updatedAt: today() });
        if (pwdChanged) target.pwdChangedAt = today();
      } else {
        list.unshift(Object.assign({ id: uid(), createdAt: today(), pwdChangedAt: today() }, data));
      }
      persist(list)
        .then(() => { toast(target ? '已更新' : '已添加', 'ok'); if (done) done(); })
        .catch(e => toast('保存失败：' + (e.message || e), 'warn', 4000));
      return true;
    }
  });
  const gen = m.body.querySelector('[data-genpwd]');
  const pwdEl = m.body.querySelector('[data-f="password"]');
  const hintEl = m.body.querySelector('#pwdHint');
  const updHint = () => {
    if (!hintEl) return;
    if (!pwdEl.value) { hintEl.textContent = '可以先留空，之后再补'; hintEl.style.color = ''; return; }
    const k = strengthOf(pwdEl.value);
    hintEl.textContent = k.text; hintEl.style.color = k.color;
  };
  if (gen) gen.addEventListener('click', () => { pwdEl.value = genPassword(); toast('已生成 16 位随机密码，记得保存', 'ok'); updHint(); });
  pwdEl.addEventListener('input', updHint);
  updHint();
}

function cardHTML(v, reveal, issues) {
  const age = pwdAge(v);
  const marks = issues.get(v.id) || [];
  return `<div class="vault-card" data-id="${esc(v.id)}">
    <div class="row-between">
      <div class="vtitle">${esc(v.title)}</div>
      <span class="row" style="gap:4px">
        ${marks.map(m => `<span class="tag ${m.cls}">${esc(m.text)}</span>`).join('')}
        <span class="tag ${age && age > OLD_DAYS ? 'amber' : 'blue'}">${esc(v.group || '未分组')}</span>
      </span>
    </div>
    <div class="vault-field"><span class="k">账号</span><span class="v">${esc(v.account || '—')}</span>
      <button class="icon-btn" data-act="copy-acc" title="复制账号"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6a1 1 0 0 0-1 1v9"/></svg></button>
    </div>
    <div class="vault-field"><span class="k">密码</span><span class="v">${reveal.has(v.id) ? esc(v.password || '') : '••••••••'}</span>
      <button class="icon-btn" data-act="reveal" title="${reveal.has(v.id) ? '隐藏' : '显示'}"><svg viewBox="0 0 24 24"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg></button>
      <button class="icon-btn" data-act="copy-pwd" title="复制密码"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6a1 1 0 0 0-1 1v9"/></svg></button>
    </div>
    ${v.url ? `<div class="vault-field"><span class="k">地址</span><span class="v">${esc(v.url)}</span>
      <button class="icon-btn" data-act="copy-url" title="复制地址"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6a1 1 0 0 0-1 1v9"/></svg></button>
    </div>` : ''}
    ${v.note ? `<div class="hint" style="white-space:pre-wrap">${esc(v.note)}</div>` : ''}
    <div class="vault-foot">
      <span class="hint">${!v.password ? '还没填密码，只记了账号' : age === null ? '未记录改密时间' : age > 180 ? `<span style="color:var(--amber)">已 ${age} 天未改</span>` : `改密于 ${age} 天前`}${v.createdAt ? ' · 建于 ' + esc(String(v.createdAt).slice(0, 10)) : ''}</span>
      <span class="row">
        <button class="icon-btn" data-act="edit" title="编辑"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>
        <button class="icon-btn danger" data-act="del" title="删除"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>
      </span>
    </div>
  </div>`;
}

const reveal = new Set();
let bound = false;
let clearTimer = null;

export function mount(root) {
  viewRoot = root;
  const blob = store.load().vaultCipher;
  if (!vc.supported()) {
    root.innerHTML = `<div class="card" style="max-width:560px"><div class="card-title mb8">需要 WebCrypto</div><div class="hint">当前环境不支持本机加密，密码库不可用。请用桌面版或较新版本的 Edge / Chrome 打开。</div></div>`;
    return;
  }
  if (!blob) { renderSetup(root); return; }
  if (!unlocked) { renderLock(root); return; }
  renderVault(root);
}

function renderSetup(root) {
  const legacy = (store.load().vault || []).filter(x => x && typeof x === 'object');
  root.innerHTML = `
    <div class="card" style="max-width:580px;margin:24px auto">
      <div class="card-head"><div class="card-title">给密码库设置主密码</div><span class="tag green">AES-256-GCM · 仅本机</span></div>
      <div class="hint mb12">密码库会用主密码加密后再保存到本机。之后每次刷新或重新打开，都要输入主密码解锁；锁定期间本地存储里只有密文。</div>
      ${legacy.length ? `<div class="hint mb12">检测到 <b>${legacy.length}</b> 条旧版明文密码。设置主密码后会立即加密迁移，并清除本地存储里的明文副本。</div>` : ''}
      <label class="field"><span>主密码（至少 8 位，建议用一句只有你知道的话）</span><input type="password" id="vNewPw" autocomplete="new-password"></label>
      <label class="field"><span>再输一次</span><input type="password" id="vNewPw2" autocomplete="new-password"></label>
      <div class="hint" id="vSetupHint" style="color:var(--red)"></div>
      <div class="row mt12"><button class="btn primary" id="vSetPw">设置主密码并进入</button></div>
      <div class="hint mt12">⚠️ 主密码只存在你脑子里：忘记主密码，里面的密码就解不开了。建议记在只有你知道的地方；可在「系统设置 → 数据与备份」定期导出加密备份（备份里只有密文）。</div>
    </div>`;
  const btn = root.querySelector('#vSetPw');
  const hint = root.querySelector('#vSetupHint');
  const submit = async () => {
    const p1 = root.querySelector('#vNewPw').value || '';
    const p2 = root.querySelector('#vNewPw2').value || '';
    hint.textContent = '';
    if (p1.length < 8) { hint.textContent = '主密码至少 8 位'; return; }
    if (p1 !== p2) { hint.textContent = '两次输入的主密码不一致'; return; }
    btn.disabled = true; btn.textContent = '加密中…';
    try {
      const blob = await vc.encryptVault(legacy, p1);
      store.update(d => { d.vaultCipher = blob; d.vault = []; });
      unlocked = legacy;
      sessionPwd = p1;
      toast('密码库已加密保存', 'ok');
      mount(root);
    } catch (e) {
      hint.textContent = '加密失败：' + (e.message || e);
      btn.disabled = false; btn.textContent = '设置主密码并进入';
    }
  };
  btn.addEventListener('click', submit);
  root.querySelectorAll('#vNewPw,#vNewPw2').forEach(el => el.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); }));
  setTimeout(() => { const el = root.querySelector('#vNewPw'); if (el) el.focus(); }, 30);
}

function renderLock(root) {
  const blob = store.load().vaultCipher || {};
  const count = Number(blob.count) || 0;
  root.innerHTML = `
    <div class="card" style="max-width:480px;margin:24px auto;text-align:center">
      <div class="card-title mb8">密码库已锁定</div>
      <div class="hint mb12">${count} 条记录 · 主密码加密保存在本机</div>
      <label class="field" style="text-align:left"><span>主密码</span><input type="password" id="vUnlockPw" autocomplete="current-password"></label>
      <div class="hint" id="vLockHint" style="color:var(--red)"></div>
      <div class="row mt12" style="justify-content:center"><button class="btn primary" id="vUnlock">解锁</button></div>
      <div class="hint mt12">忘记主密码就只能用包含这个密码库的旧备份恢复（备份里是密文，仍需要当时的主密码）。</div>
    </div>`;
  const btn = root.querySelector('#vUnlock');
  const input = root.querySelector('#vUnlockPw');
  const hint = root.querySelector('#vLockHint');
  const submit = async () => {
    const pw = input.value || '';
    if (!pw) { input.focus(); return; }
    hint.textContent = '';
    btn.disabled = true; btn.textContent = '解锁中…';
    try {
      const entries = await vc.decryptVault(store.load().vaultCipher, pw);
      unlocked = entries;
      sessionPwd = pw;
      reveal.clear();
      mount(root);
    } catch (e) {
      hint.textContent = '主密码不对，或密码库数据已损坏';
      btn.disabled = false; btn.textContent = '解锁';
      input.select();
    }
  };
  btn.addEventListener('click', submit);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  setTimeout(() => input.focus(), 30);
}

function renderVault(root) {
  const all = items();
  const gps = groups();
  if (!filter.group) filter.group = store.settings().vaultGroup || '全部';
  if (filter.group !== '全部' && !gps.includes(filter.group)) filter.group = '全部';
  const chk = analyze(all);
  const flagTotal = chk.weak + chk.dup + chk.old;
  const sortBy = store.settings().vaultSort || 'updated';
  const list = all.filter(v => {
    if (filter.group !== '全部' && (v.group || '未分组') !== filter.group) return false;
    if (!filter.q) return true;
    const q = filter.q.toLowerCase();
    return [v.title, v.account, v.url, v.note, v.group].some(x => (x || '').toLowerCase().includes(q));
  }).filter(v => {
    if (!onlyIssue) return true;
    const tags = (chk.issues.get(v.id) || []).map(x => x.text);
    if (onlyIssue === 'weak') return tags.some(t => t.startsWith('弱·'));
    if (onlyIssue === 'dup') return tags.some(t => t === '重复使用');
    return tags.some(t => t.includes('天未换'));
  });
  const newest = all.map(v => String(v.updatedAt || v.createdAt || '')).filter(Boolean).sort().pop() || '';
  const countOf = g => (g === '全部' ? all.length : all.filter(v => (v.group || '未分组') === g).length);
  const stampOf = v => String(v.updatedAt || v.createdAt || '');
  if (sortBy === 'title') list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'));
  else if (sortBy === 'group') {
    list.sort((a, b) => String(a.group || '未分组').localeCompare(String(b.group || '未分组'), 'zh') || stampOf(b).localeCompare(stampOf(a)));
  } else if (sortBy === 'created') list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  else list.sort((a, b) => stampOf(b).localeCompare(stampOf(a)));

  root.innerHTML = `
    <div class="row-between mb12 wrap">
      <div class="row wrap grow">
        <input type="text" id="vq" placeholder="搜索标题 / 账号 / 地址 / 备注" value="${esc(filter.q)}" style="max-width:280px">
        <select id="vsort" style="max-width:130px" title="排序方式">
          <option value="updated" ${sortBy === 'updated' ? 'selected' : ''}>最近更新</option>
          <option value="title" ${sortBy === 'title' ? 'selected' : ''}>按标题</option>
          <option value="group" ${sortBy === 'group' ? 'selected' : ''}>按分组</option>
          <option value="created" ${sortBy === 'created' ? 'selected' : ''}>按创建时间</option>
        </select>
      </div>
      <div class="row">
        <button class="btn sm" id="vchange" title="用新主密码重新加密整个密码库">修改主密码</button>
        <button class="btn sm" id="vlock" title="锁定后需要重新输入主密码">锁定</button>
        <button class="btn primary" id="vadd"><svg viewBox="0 0 24 24" class="mini"><path d="M12 5v14M5 12h14"/></svg>新增条目</button>
      </div>
    </div>
    ${all.length ? `<div class="row wrap mb12" style="gap:6px">
      ${gps.map(g => `<span class="tag ${filter.group === g ? 'blue' : ''}" data-gchip="${esc(g)}" style="cursor:pointer" title="只看「${esc(g)}」">${esc(g)} · ${countOf(g)}</span>`).join('')}
      <span class="hint" style="align-self:center">共 ${all.length} 条 · 最近更新 ${esc(newest || '—')}</span>
    </div>` : ''}
    ${all.length ? `<div class="hint mb12">安全检查：${flagTotal
      ? `<span class="${onlyIssue === 'weak' ? 'tag red' : ''}" data-issue="weak" style="cursor:pointer"><b>${chk.weak}</b> 个弱密码</span> · <span class="${onlyIssue === 'dup' ? 'tag red' : ''}" data-issue="dup" style="cursor:pointer"><b>${chk.dup}</b> 个重复使用</span> · <span class="${onlyIssue === 'old' ? 'tag amber' : ''}" data-issue="old" style="cursor:pointer"><b>${chk.old}</b> 个超过 ${OLD_DAYS} 天未改</span>`
      : '没发现明显问题（弱密码 / 重复使用 / 长期未换）'}${onlyIssue ? ' · <span class="tag blue" data-issue="" style="cursor:pointer">显示全部</span>' : ''}</div>` : ''}
    ${list.length ? `<div class="grid grid-cards">${list.map(v => cardHTML(v, reveal, chk.issues)).join('')}</div>`
      : `<div class="card"><div class="empty">${all.length ? '没有匹配的条目' : '还没有保存任何账号，点右上角新增'}</div></div>`}
    <div class="hint mt12">密码库已用主密码加密保存在本机（AES-256-GCM · PBKDF2-SHA256）。锁定或刷新后需要重新输入主密码；复制密码后按设置自动清空剪贴板。</div>
  `;

  const q = root.querySelector('#vq');
  q.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !q.value) return;
    filter.q = '';
    rerender(() => renderVault(root));
    requestAnimationFrame(() => { const n = document.querySelector('#vq'); if (n) n.focus(); });
  });
  q.addEventListener('input', () => {
    filter.q = q.value;
    const p = q.selectionStart;
    rerender(() => renderVault(root));
    const n = root.querySelector('#vq');
    if (n) { n.focus(); n.setSelectionRange(p, p); }
  });
  root.querySelectorAll('[data-issue]').forEach(el => el.addEventListener('click', () => { onlyIssue = el.dataset.issue || ''; renderVault(root); }));
  root.querySelectorAll('[data-gchip]').forEach(el => el.addEventListener('click', () => {
    filter.group = el.dataset.gchip;
    store.setSetting('vaultGroup', filter.group);
    rerender(() => renderVault(root));
  }));
  root.querySelector('#vadd').addEventListener('click', () => {
    presetGroup = filter.group && filter.group !== '全部' ? filter.group : '';
    editEntry(null, () => renderVault(root));
    presetGroup = '';
  });
  root.querySelector('#vsort').addEventListener('change', e => { store.setSetting('vaultSort', e.target.value); rerender(() => renderVault(root)); });
  root.querySelector('#vlock').addEventListener('click', () => {
    unlocked = null; sessionPwd = ''; reveal.clear();
    toast('密码库已锁定', 'ok');
    mount(root);
  });
  root.querySelector('#vchange').addEventListener('click', () => changeMasterModal());

  async function smartCopy(text, what) {
    if (!String(text || '').trim()) { toast(`这条没有填${what}`, 'warn'); return; }
    const ok = await copyText(text);
    if (!ok) { toast('复制失败，请手动选择', 'warn'); return; }
    const raw = Number(store.load().settings.clipboardClear);
    const sec = Number.isFinite(raw) ? raw : 15;
    toast(sec > 0 ? `${what}已复制，${sec} 秒后自动清空剪贴板` : `${what}已复制`, 'ok');
    if (clearTimer) clearTimeout(clearTimer);
    if (sec > 0) {
      clearTimer = setTimeout(async () => {
        clearTimer = null;
        try { const now = await navigator.clipboard.readText(); if (now !== text) return; } catch (e) { /* 读不到就照原设定清 */ }
        navigator.clipboard.writeText('').catch(() => { });
      }, sec * 1000);
    }
  }

  if (!bound) {
    bound = true;
    root.addEventListener('click', async e => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const card = btn.closest('.vault-card');
      if (!card) return;
      const v = items().find(x => x.id === card.dataset.id);
      if (!v) { toast('这条记录已不存在，刷新一下再试', 'warn'); mount(root); return; }
      switch (btn.dataset.act) {
        case 'reveal': reveal.has(v.id) ? reveal.delete(v.id) : reveal.add(v.id); renderVault(root); break;
        case 'copy-acc': smartCopy(v.account || '', '账号'); break;
        case 'copy-both': smartCopy((v.account || '') + '\n' + (v.password || ''), '账号和密码'); break;
        case 'copy-pwd':
          smartCopy(v.password || '', '密码');
          if (reveal.has(v.id)) { reveal.delete(v.id); rerender(() => renderVault(root)); }
          break;
        case 'copy-url': smartCopy(v.url || '', '地址'); break;
        case 'edit': editEntry(v.id, () => renderVault(root)); break;
        case 'del':
          if (await confirmBox('删除条目', `确定删除「${v.title}」？此操作不可撤销。`)) {
            const next = items().filter(x => x.id !== v.id);
            try {
              await persist(next);
              toast('已删除'); renderVault(root);
            } catch (err) { toast('保存失败：' + (err.message || err), 'warn', 4000); }
          }
          break;
      }
    });
  }
}

function changeMasterModal() {
  modal({
    title: '修改主密码', okText: '修改',
    body: `<label class="field"><span>当前主密码</span><input type="password" data-f="old" autocomplete="current-password"></label>
      <label class="field"><span>新主密码（至少 8 位）</span><input type="password" data-f="new" autocomplete="new-password"></label>
      <label class="field"><span>再输一次新主密码</span><input type="password" data-f="new2" autocomplete="new-password"></label>
      <div class="hint">修改后会立即用新密码重新加密整个密码库；之前导出的备份仍需要旧主密码才能解开。</div>`,
    onOk(body) {
      const g = f => body.querySelector('[data-f="' + f + '"]').value;
      const oldPw = g('old'), newPw = g('new'), new2 = g('new2');
      if (!oldPw) { toast('请输入当前主密码', 'warn'); return false; }
      if (newPw.length < 8) { toast('新主密码至少 8 位', 'warn'); return false; }
      if (newPw !== new2) { toast('两次输入的新主密码不一致', 'warn'); return false; }
      changeMaster(oldPw, newPw);
      return true;
    }
  });
}

async function changeMaster(oldPw, newPw) {
  try {
    await vc.decryptVault(store.load().vaultCipher, oldPw);   // 先验证当前主密码
    const nb = await vc.encryptVault(items(), newPw);
    store.update(d => { d.vaultCipher = nb; d.vault = []; });
    sessionPwd = newPw;
    toast('主密码已修改，密码库已用新密码重新加密', 'ok');
  } catch (e) {
    toast('当前主密码不对，未修改', 'warn');
  }
}

/* 整机锁屏时把内存里的密码库也锁上 */
window.addEventListener('wb:lock-vault', () => {
  unlocked = null;
  sessionPwd = '';
  reveal.clear();
  if (viewRoot && location.hash.replace(/^#\//, '').split('?')[0] === 'vault') mount(viewRoot);
});
