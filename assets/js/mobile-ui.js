import { openQuickCapture } from './lib/quickcapture.js';
import * as store from './lib/store.js';
import * as applock from './lib/applock.js';
import { confirmBox, toast } from './lib/ui.js';
import { askPin } from './lib/pinui.js';

const body = document.body;
const byId = id => document.getElementById(id);
const hashKey = () => (location.hash.replace(/^#\//, '') || 'home').split('?')[0];
const closeDrawer = () => body.classList.remove('drawer-open');

/* 首次引导还没走完时，在其它页面底部留一个「继续选择模板」的入口 */
let resumeBar = null;
function updateOnboardingUi() {
  const st = store.settings();
  const key = hashKey();
  const show = !st.mobileOnboarded && key !== 'templates';
  if (show && !resumeBar) {
    resumeBar = document.createElement('button');
    resumeBar.id = 'tplResumeBar';
    resumeBar.type = 'button';
    resumeBar.className = 'm-resume-bar';
    resumeBar.textContent = '还有模板没选完 · 继续选择';
    resumeBar.addEventListener('click', () => { location.hash = '#/templates'; });
    document.body.appendChild(resumeBar);
  }
  if (resumeBar) resumeBar.style.display = show ? '' : 'none';
  body.classList.toggle('onboarding-pending', show);
}

function markChrome() {
  const key = hashKey();
  body.dataset.page = key;
  // 今天 / 任务 / 笔记 高亮各自 Tab；其余页面（含「更多」里的模块）都算「更多」
  const tab = (key === 'home' || key === 'tasks' || key === 'notes') ? key : 'hub';
  document.querySelectorAll('#mobileTabbar [data-mtab]').forEach(a => a.classList.toggle('active', a.dataset.mtab === tab));
  if (key !== 'notes') window.__wbMobileBack = null;
  closeDrawer();
  updateOnboardingUi();
}

/* 左侧抽屉：快速索引全部模块（遮罩点击 / 选一项 / 返回键都会关闭） */
const menuBtn = byId('mobileMenuBtn');
if (menuBtn) menuBtn.addEventListener('click', () => {
  body.classList.add('drawer-open');
  const aside = document.querySelector('.sidebar');
  const active = aside && aside.querySelector('.nav-item.active');
  if (active && active.scrollIntoView) active.scrollIntoView({ block: 'center' });
});
const drawerMask = byId('drawerMask');
if (drawerMask) drawerMask.addEventListener('click', closeDrawer);
document.querySelectorAll('.sidebar .nav-item').forEach(a => a.addEventListener('click', closeDrawer));

const quick = byId('mobileQuickAdd');
if (quick) quick.addEventListener('click', () => {
  openQuickCapture(() => { window.dispatchEvent(new Event('hashchange')); });
});

window.addEventListener('hashchange', markChrome);
window.addEventListener('wb:onboarded', updateOnboardingUi);

markChrome();

/* ---------- 首次打开：先问要不要 PIN，再选模板（只走一次；走完记在 settings.mobileOnboarded） ---------- */
function waitNoModal(maxMs = 120000) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const tick = () => {
      if (!document.querySelector('#modalWrap .modal-mask') || Date.now() - t0 > maxMs) return resolve();
      setTimeout(tick, 250);
    };
    setTimeout(tick, 350);          // 保密提醒在 boot 时同步弹出，先让它出现
  });
}

async function firstRunFlow() {
  try {
    const st = store.settings();
    const needPin = !applock.hasPin() && !st.pinAsked;
    const needTpl = !st.mobileOnboarded;
    if (!needPin && !needTpl) return;
    await waitNoModal();          // 等保密提醒关掉
    const st2 = store.settings();
    const needPin2 = !applock.hasPin() && !st2.pinAsked;
    const needTpl2 = !st2.mobileOnboarded;
    if (!needPin2 && !needTpl2) return;
    if (needPin2) {
      const yes = await confirmBox('要不要设置 PIN 锁？', '给手机设一个 4~12 位数字的 PIN：离开一会儿会自动锁住界面。现在不设也可以，之后在「设置 → PIN 锁」里随时能开。', '现在设置', false);
      store.setSetting('pinAsked', true);      // 问过一次就不再问（与模板引导分开记，升级用户也会问这一次）
      if (yes) {
        const pin = await askPin('设置 PIN', '保存');
        if (pin) {
          await applock.setPin(pin);
          if (!Number(store.settings().autoLockMin)) store.setSetting('autoLockMin', 5);
          toast('PIN 已设置：离开 5 分钟自动锁屏（可在设置里改）', 'ok', 3200);
        }
      }
    }
    if (!store.settings().mobileOnboarded) location.hash = '#/templates';
  } catch (e) { /* 忽略 */ }
}

/* Android 返回键：先关抽屉 / 弹窗 / 页面内部层级（如笔记编辑）→ 返回上一页 → 退出 */
(async () => {
  try {
    const App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (!App || !App.addListener) return;
    App.addListener('backButton', () => {
      if (body.classList.contains('drawer-open')) { closeDrawer(); return; }
      const modal = document.querySelector('#modalWrap .modal-mask');
      if (modal) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return; }
      const pal = document.querySelector('#palette');
      if (pal && !pal.hidden) { if (pal._close) pal._close(); return; }
      if (typeof window.__wbMobileBack === 'function' && window.__wbMobileBack()) return;
      if (history.length > 1) history.back();
      else if (App.exitApp) App.exitApp();
    });
  } catch (e) { /* 忽略 */ }
})();

setTimeout(firstRunFlow, 500);