import * as store from '../lib/store.js';
import * as applock from '../lib/applock.js';
import { esc, modal, toast, confirmBox } from '../lib/ui.js';
import { askPin } from '../lib/pinui.js';
import { TEMPLATES, enabledTemplateKeys } from '../lib/templates-config.js';
import * as cloud from '../lib/cloud-sync.js';

export const meta = { key: 'system', title: '设置', sub: '' };

/* ---------- 主题（手机端只留：跟随系统 / 浅色 / 深色；主题 id 仍用桌面版那套 CSS 变量） ---------- */
const LIGHT_THEME = 'chenwu';
const DARK_THEME = 'yehang';
const DARK_IDS = ['yehang', 'moye', 'shentan'];

export function systemPrefersDark() {
  return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

export function effectiveTheme() {
  const st = store.settings();
  if (!st.themeAuto) return st.theme || LIGHT_THEME;
  return systemPrefersDark() ? DARK_THEME : LIGHT_THEME;
}

export function applyTheme(id) {
  const tid = id || LIGHT_THEME;
  document.documentElement.dataset.theme = tid;
  return tid;
}

function hex2rgb(hex) {
  const h = hex.replace('#', '');
  const n = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
}
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  const l = (mx + mn) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export function applyAccent(hex, themeId) {
  const el = document.documentElement;
  const keys = ['--accent', '--accent-soft', '--accent-line', '--accent-hover', '--on-accent'];
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) { keys.forEach(k => el.style.removeProperty(k)); return; }
  const [h, s, l] = rgb2hsl(...hex2rgb(hex));
  const dark = DARK_IDS.includes(themeId);
  const soft = dark ? `hsl(${h} ${Math.min(s, 45)}% 20%)` : `hsl(${h} ${Math.min(s, 55)}% 94%)`;
  const line = dark ? `hsl(${h} ${Math.min(s, 50)}% 34%)` : `hsl(${h} ${Math.min(s, 60)}% 82%)`;
  const hover = `hsl(${h} ${s}% ${dark ? Math.min(90, l + 10) : Math.max(12, l - 9)}%)`;
  el.style.setProperty('--accent', hex);
  el.style.setProperty('--accent-soft', soft);
  el.style.setProperty('--accent-line', line);
  el.style.setProperty('--accent-hover', hover);
  el.style.setProperty('--on-accent', (dark ? l > 55 : l > 62) ? '#16202A' : '#FFFFFF');
}

let mqBound = false;
export function watchSystemTheme() {
  if (mqBound || !window.matchMedia) return;
  mqBound = true;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (!store.settings().themeAuto) return;
    const tid = applyTheme(effectiveTheme());
    applyAccent(store.settings().accent, tid);
  };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
  else if (mq.addListener) mq.addListener(onChange);
}

function fmtCloudTime(ts) {
  if (!ts) return '';
  const d = new Date(Number(ts));
  if (isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/* ---------- 页面 ---------- */
export function mount(root) {
  const st = store.settings();
  const themeMode = st.themeAuto ? 'auto' : (DARK_IDS.includes(st.theme) ? 'dark' : 'light');
  const pinOn = applock.hasPin();
  const tplCount = enabledTemplateKeys(st).length;
  const cloudCfg = cloud.loadConfig();
  const cloudStatus = (cloudCfg.lastSyncAt ? '上次同步：' + fmtCloudTime(cloudCfg.lastSyncAt) : '还没同步过')
    + (cloudCfg.lastError ? ' · 上次失败：' + cloudCfg.lastError : '')
    + (cloud.isConfigured(cloudCfg) ? '' : ' · 还没配置');
  root.innerHTML = `
    <div class="card mb12">
      <div class="card-title mb8">外观</div>
      <div class="m-seg" id="mThemeSeg">
        <button type="button" class="m-seg-btn ${themeMode === 'auto' ? 'on' : ''}" data-theme-mode="auto">跟随系统</button>
        <button type="button" class="m-seg-btn ${themeMode === 'light' ? 'on' : ''}" data-theme-mode="light">浅色</button>
        <button type="button" class="m-seg-btn ${themeMode === 'dark' ? 'on' : ''}" data-theme-mode="dark">深色</button>
      </div>
    </div>

    <div class="card mb12">
      <div class="m-row-between">
        <div><div class="card-title">隐私模式</div><div class="hint">隐藏密码、健康、随手记、心情、记账</div></div>
        <label class="switch"><input type="checkbox" id="mPrivacy" ${st.privacy ? 'checked' : ''}></label>
      </div>
    </div>

    <div class="card mb12">
      <div class="card-title mb8">PIN 锁</div>
      <div class="m-row-between">
        <div><div>${pinOn ? '已设置 PIN' : '未设置 PIN'}</div><div class="hint">离开一会儿自动锁定界面</div></div>
        <span class="row" style="gap:6px">${pinOn ? '<button type="button" class="btn sm" id="mPinChange">修改</button><button type="button" class="btn sm" id="mPinClear">清除</button>' : '<button type="button" class="btn primary sm" id="mPinSet">设置 PIN</button>'}</span>
      </div>
      ${pinOn ? `<label class="field mt12"><span>空闲多久自动锁定</span>
        <select id="mAutoLock">
          ${[[0, '不自动锁'], [1, '1 分钟'], [5, '5 分钟'], [15, '15 分钟'], [30, '30 分钟']].map(([v, l]) => `<option value="${v}" ${(Number(st.autoLockMin) || 0) === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>` : ''}
    </div>

    <div class="card mb12">
      <div class="card-title mb8">今天的生活模板</div>
      <a class="m-list-row" href="#/templates" style="border-bottom:0;padding:8px 2px"><span>选择今天要显示的生活模板</span><span class="m-arrow">已选 ${tplCount}/${TEMPLATES.length} 项 ›</span></a>
      <div class="hint">选中的会作为快捷卡片出现在「今天」页；左侧抽屉和「更多」里的全部模块不受影响。</div>
    </div>

    <div class="card mb12">
      <div class="card-title mb8">数据</div>
      <div class="m-list">
        <a class="m-list-row" href="#/sync"><span>导出 / 导入 / 扫码互传</span><span class="m-arrow">›</span></a>
        <a class="m-list-row" href="#/files"><span>资料库（PDF / Word / 图片）</span><span class="m-arrow">›</span></a>
        <button type="button" class="m-list-row danger" id="mWipe"><span>清除本机数据</span><span class="m-arrow">›</span></button>
      </div>
      <div class="hint mt8">数据默认只在这台设备上；开启云同步后会加密备份到你的 GitHub 私有仓库。换手机前先从「导出 / 导入」备份一份。</div>
    </div>

    <div class="card mb12" id="cloudCard">
      <div class="card-title mb8">云同步（GitHub 私有备份）</div>
      <div class="hint mb8">把本机数据先用「同步密码」加密，再保存到你自己的 GitHub 私有仓库。手机和平板填同一套仓库 / 令牌 / 密码，点「立即同步（合并）」即可两边合并；上传的只是密文。</div>
      <label class="field"><span>仓库（owner/仓库名）</span><input type="text" id="clRepo" value="${esc(cloudCfg.repo)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="field"><span>分支</span><input type="text" id="clBranch" value="${esc(cloudCfg.branch || 'main')}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="field"><span>备份文件（仓库里的路径）</span><input type="text" id="clPath" value="${esc(cloudCfg.path || 'workbench-backup.json')}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="field"><span>访问令牌（只保存在本机）</span><input type="password" id="clToken" placeholder="${cloudCfg.token ? '已保存（留空保持不变）' : 'github_pat_…'}" autocomplete="off"></label>
      <label class="field"><span>同步密码（至少 6 位，自己记好）</span><input type="password" id="clPass" placeholder="${cloudCfg.pass ? '已保存（留空保持不变）' : '至少 6 位'}" autocomplete="new-password"></label>
      <div class="m-row-between" style="gap:10px">
        <div><div>自动同步</div><div class="hint">打开 App、改完数据后自动合并同步（约 20 秒后）</div></div>
        <label class="switch"><input type="checkbox" id="clAuto" ${cloudCfg.auto ? 'checked' : ''}></label>
      </div>
      <div class="row wrap mt12">
        <button type="button" class="btn primary" id="clSave">保存设置</button>
        <button type="button" class="btn" id="clSync">立即同步（合并）</button>
      </div>
      <div class="row wrap mt8">
        <button type="button" class="btn sm" id="clPush">上传本机覆盖云端</button>
        <button type="button" class="btn sm" id="clPull">从云端覆盖本机</button>
        <button type="button" class="btn sm" id="clClear">清除云设置</button>
      </div>
      <div class="hint mt8" id="clStatus">${esc(cloudStatus)}</div>
      <div class="hint mt6">云端只有加密后的数据，没有同步密码解不开；令牌和密码只保存在这台设备，不会进入导出备份。合并时删除不会传播；忘记同步密码无法恢复；超过约 24MB 的资料库文件暂不上传。</div>
    </div>

    <div class="card mb12">
      <div class="card-title mb8">关于</div>
      <div>个人工作台 · 手机版 0.8.0</div>
      <div class="hint mt6">平时离线运行；只有开启云同步时才会连接 GitHub 上传加密后的数据，云端只保存密文。不注册。请不要存放涉密文件或工作秘密；台账、报告只是个人备忘，不作为正式台账。</div>
    </div>
  `;

  root.querySelectorAll('[data-theme-mode]').forEach(b => b.addEventListener('click', () => {
    const mode = b.dataset.themeMode;
    if (mode === 'auto') store.setSetting('themeAuto', true);
    else store.update(d => { d.settings.themeAuto = false; d.settings.theme = mode === 'dark' ? DARK_THEME : LIGHT_THEME; });
    const tid = applyTheme(effectiveTheme());
    applyAccent(store.settings().accent, tid);
    mount(root);
    toast('已切换', 'ok');
  }));

  const pv = root.querySelector('#mPrivacy');
  pv.addEventListener('change', () => {
    const next = pv.checked;
    store.setSetting('privacy', next);
    document.body.classList.toggle('privacy-on', next);
    if (next) window.dispatchEvent(new Event('wb:privacy-on'));
    toast(next ? '隐私模式已开启' : '隐私模式已关闭', 'ok');
    mount(root);
  });

  const pinSet = root.querySelector('#mPinSet');
  const pinChange = root.querySelector('#mPinChange');
  const wirePin = (btn, title) => {
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const pin = await askPin(title, '保存');
      if (!pin) return;
      try { await applock.setPin(pin); toast('PIN 已设置', 'ok'); mount(root); }
      catch (e) { toast(e.message || '设置失败', 'warn'); }
    });
  };
  wirePin(pinSet, '设置 PIN');
  wirePin(pinChange, '修改 PIN');
  const pinClear = root.querySelector('#mPinClear');
  if (pinClear) pinClear.addEventListener('click', async () => {
    if (!(await confirmBox('清除 PIN', '清除后打开工作台就不需要 PIN 了，确定吗？', '清除'))) return;
    applock.clearPin();
    store.setSetting('autoLockMin', 0);
    toast('PIN 已清除');
    mount(root);
  });
  const autoLock = root.querySelector('#mAutoLock');
  if (autoLock) autoLock.addEventListener('change', () => {
    store.setSetting('autoLockMin', Number(autoLock.value) || 0);
    toast('已保存', 'ok');
  });

  root.querySelector('#mWipe').addEventListener('click', async () => {
    if (!(await confirmBox('清除本机数据', '会删除这台手机上的全部数据（任务、笔记、资料库等）以及云同步设置（仓库 / 令牌 / 同步密码）；云端已上传的备份不会被删除。无法恢复。建议先到「导出 / 导入」备份。确定继续？', '清除'))) return;
    try { localStorage.removeItem('wb.data.v1'); } catch (e) { /* 忽略 */ }
    try { localStorage.removeItem('wb.cloud.v1'); } catch (e) { /* 忽略 */ }
    try { indexedDB.deleteDatabase('wb-files'); } catch (e) { /* 忽略 */ }
    location.reload();
  });

  /* ---------- 云同步 ---------- */
  const clStatus = root.querySelector('#clStatus');
  const setCloudStatus = msg => { if (clStatus) clStatus.textContent = msg || ''; };
  const cloudVal = id => { const el = root.querySelector('#' + id); return el ? String(el.value || '').trim() : ''; };

  root.querySelector('#clSave').addEventListener('click', () => {
    const repo = cloudVal('clRepo');
    const branch = cloudVal('clBranch') || 'main';
    const path = cloudVal('clPath') || 'workbench-backup.json';
    const token = cloudVal('clToken');
    const pass = cloudVal('clPass');
    const auto = !!root.querySelector('#clAuto').checked;
    const prev = cloud.loadConfig();
    const parts = repo.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) { toast('仓库要写成 owner/仓库名，例如 XUN2005/personal-workbench-backup', 'warn', 3200); return; }
    if (/\s/.test(branch) || /\s/.test(path)) { toast('分支名和文件路径不能有空格', 'warn'); return; }
    if (!token && !prev.token) { toast('请填入访问令牌（github_pat_ 开头）', 'warn', 3000); return; }
    if (pass && pass.length < 6) { toast('同步密码至少 6 位', 'warn'); return; }
    if (!pass && !prev.pass) { toast('请设置同步密码（至少 6 位）', 'warn'); return; }
    const patch = { repo, branch, path, auto };
    if (token) patch.token = token;
    if (pass) patch.pass = pass;
    cloud.saveConfig(patch);
    toast('云同步设置已保存', 'ok');
    mount(root);
  });

  const runCloud = async (mode, label, btn) => {
    if (!cloud.isConfigured(cloud.loadConfig())) { toast('请先填写仓库、访问令牌和同步密码，并点「保存设置」', 'warn', 3200); return; }
    const orig = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '同步中…'; }
    setCloudStatus(label + '…');
    try {
      const res = await cloud.cloudSync(mode);
      let text = label + '完成';
      if (res.applied) text += ' · 已获取云端的新数据';
      if (res.uploaded) text += ' · 已上传本机加密数据';
      if (res.attachments) text += ' · 资料库文件 ' + res.attachments + ' 个';
      toast(text, 'ok', 3200);
      if (mode === 'pull-replace') { setTimeout(() => location.reload(), 500); return; }
      mount(root);
    } catch (e) {
      const msg = (e && e.message) || String(e);
      setCloudStatus(label + '失败：' + msg);
      toast('云同步失败：' + msg, 'warn', 4200);
      if (btn) { btn.disabled = false; btn.textContent = orig; }
    }
  };
  root.querySelector('#clSync').addEventListener('click', e => runCloud('merge', '合并同步', e.currentTarget));
  root.querySelector('#clPush').addEventListener('click', async e => {
    if (!(await confirmBox('上传本机覆盖云端', '会用这台设备的数据覆盖云端备份。另一台设备下次同步会合并，但云端里只属于旧备份的内容可能被覆盖。确定吗？', '覆盖上传'))) return;
    runCloud('push-replace', '上传覆盖', e.currentTarget);
  });
  root.querySelector('#clPull').addEventListener('click', async e => {
    if (!(await confirmBox('从云端覆盖本机', '会用云端备份完整替换这台设备的数据，本机独有的内容会丢失。确定吗？', '覆盖本机'))) return;
    runCloud('pull-replace', '云端覆盖本机', e.currentTarget);
  });
  root.querySelector('#clClear').addEventListener('click', async () => {
    if (!(await confirmBox('清除云设置', '只会清除这台设备上保存的仓库 / 令牌 / 同步密码，不会删除云端备份。确定吗？', '清除'))) return;
    cloud.clearConfig();
    toast('云设置已清除（云端备份还在）', 'ok');
    mount(root);
  });
}
