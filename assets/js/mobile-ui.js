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

/* 等 App 首屏渲染完成（app.js 的 boot 末尾会 route() + 保密提醒）：
   路由重绘会关掉所有弹窗；如果首次引导弹窗开得太早，会被这一下关掉，之后就再也不问了。 */
function waitBoot(maxMs = 10000) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const tick = () => {
      const view = document.querySelector('#view');
      const title = document.querySelector('#pageTitle');
      const ready = !!(view && view.childElementCount > 0 && title && title.textContent);
      if (ready || Date.now() - t0 > maxMs) return resolve();
      setTimeout(tick, 100);
    };
    tick();
  });
}

/* 首次启动询问是否开启云同步：只问一次（记在本机 localStorage；清除本机数据后会重新问） */
const CLOUD_PROMPT_KEY = 'wb.cloudPrompt.v1';
function cloudPromptAsked() { try { return localStorage.getItem(CLOUD_PROMPT_KEY) === '1'; } catch (e) { return false; } }
/* 已经配置好云同步（有令牌和同步密码）的老用户：不用再问“要不要开启” */
function cloudAlreadySetUp() { try { const c = JSON.parse(localStorage.getItem('wb.cloud.v1') || '{}'); return !!(c && c.token && c.pass && String(c.pass).length >= 6); } catch (e) { return false; } }
function markCloudPromptAsked() { try { localStorage.setItem(CLOUD_PROMPT_KEY, '1'); } catch (e) { /* 忽略 */ } }

async function firstRunFlow() {
  try {
    const st = store.settings();
    const needPin = !applock.hasPin() && !st.pinAsked;
    const needTpl = !st.mobileOnboarded;
    const needCloud = !cloudPromptAsked() && !cloudAlreadySetUp();
    if (!needPin && !needTpl && !needCloud) return;
    await waitNoModal();          // 等保密提醒关掉
    const st2 = store.settings();
    const needPin2 = !applock.hasPin() && !st2.pinAsked;
    const needTpl2 = !st2.mobileOnboarded;
    const needCloud2 = !cloudPromptAsked() && !cloudAlreadySetUp();
    if (!needPin2 && !needTpl2 && !needCloud2) return;
    await waitBoot();            // 等首屏（路由 + 保密提醒）稳定，否则弹窗会被关掉
    await waitNoModal();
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
    if (needCloud2) {
      const yes = await confirmBox(
        '要不要开启云端同步？',
        '开启后，你在这台设备上的数据会用「同步密码」加密，再备份到你自己的 GitHub 私有仓库（只有你们能看），手机和平板可以共用一份数据。同步密码需要你自己设置（至少 6 位，忘了无法找回）。点「取消」就是暂不开启，之后在 更多 → 系统设置 → 云同步 里随时可以开启。',
        '开启云端同步', false
      );
      markCloudPromptAsked();
      if (yes) window.__wbCloudWanted = true;
    }
    if (!store.settings().mobileOnboarded) location.hash = '#/templates';
    else if (window.__wbCloudWanted) {
      if (location.hash === '#/system') window.dispatchEvent(new Event('hashchange'));
      else location.hash = '#/system';
    }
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