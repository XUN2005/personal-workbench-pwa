import * as store from '../lib/store.js';
import * as applock from '../lib/applock.js';
import { esc, modal, toast, confirmBox } from '../lib/ui.js';
import { askPin } from '../lib/pinui.js';
import { TEMPLATES, enabledTemplateKeys } from '../lib/templates-config.js';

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

/* ---------- 页面 ---------- */
export function mount(root) {
  const st = store.settings();
  const themeMode = st.themeAuto ? 'auto' : (DARK_IDS.includes(st.theme) ? 'dark' : 'light');
  const pinOn = applock.hasPin();
  const tplCount = enabledTemplateKeys(st).length;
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
      <div class="hint mt8">数据只在这台手机上；换手机前先在「导出 / 导入」里备份。</div>
    </div>

    <div class="card mb12">
      <div class="card-title mb8">关于</div>
      <div>个人工作台 · 手机版 0.7.0</div>
      <div class="hint mt6">离线运行、不联网、不注册、不上传。请不要存放涉密文件或工作秘密；台账、报告只是个人备忘，不作为正式台账。</div>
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
    if (!(await confirmBox('清除本机数据', '会删除这台手机上的全部数据（任务、笔记、资料库等），无法恢复。建议先到「导出 / 导入」备份。确定继续？', '清除'))) return;
    try { localStorage.removeItem('wb.data.v1'); } catch (e) { /* 忽略 */ }
    try { indexedDB.deleteDatabase('wb-files'); } catch (e) { /* 忽略 */ }
    location.reload();
  });
}
