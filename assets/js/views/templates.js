import * as store from '../lib/store.js';
import { esc, toast } from '../lib/ui.js';
import { TEMPLATES, GROUPS, enabledTemplateKeys } from '../lib/templates-config.js';

export const meta = { key: 'templates', title: '今天的生活模板', sub: '' };

/* 模板管理 = 首次引导的「选择模板」+ 设置里的「今天的生活模板」共用一页。
   这里只决定哪些生活类模块出现在「今天」页；左侧抽屉和「更多」里的全部模块始终都在。
   每张卡片：点主体直接跳进该模块；右侧开关决定要不要放到「今天」。 */
export function mount(root) {
  const st = store.settings();
  const onboarding = !st.mobileOnboarded;
  const sel = new Set(enabledTemplateKeys(st));

  const pageTitle = document.getElementById('pageTitle');
  if (pageTitle) pageTitle.textContent = onboarding ? '选择模板' : '今天的生活模板';

  const groupsHtml = GROUPS.map(g => {
    const items = TEMPLATES.filter(t => t.group === g);
    if (!items.length) return '';
    return `<section class="tpl-group">
      <div class="tpl-group-title">${g}</div>
      ${items.map(t => `<div class="tpl-card" data-tkey="${t.key}">
        <button type="button" class="tpl-main" data-tgoto="${esc(t.href)}" title="点开看看这个模板">
          <span class="tpl-emoji">${t.emoji}</span>
          <span class="tpl-text">
            <span class="tpl-name">${esc(t.name)}</span>
            <span class="tpl-desc">${esc(t.desc)}</span>
          </span>
        </button>
        <label class="switch" title="要不要放到「今天」页"><input type="checkbox" data-tsw="${t.key}" ${sel.has(t.key) ? 'checked' : ''}></label>
      </div>`).join('')}
    </section>`;
  }).join('');

  root.innerHTML = `
    ${onboarding ? `<div class="card mb12">
      <div class="card-title">欢迎使用个人工作台</div>
      <div class="hint mt6">除了基础功能，下面这些<b>生活模板</b>可以放到「今天」页，默认都帮你放上：</div>
      <div class="hint mt6">基础功能（始终可用）：今天 · 任务 · 笔记 · 快速记录 · 更多 · 设置</div>
      <div class="hint mt6">不想放在今天就把右边开关关掉；点模板名称可以先跳进去看看，看完点底部「继续选择模板」回来。左侧抽屉和「更多」里的全部模块不受这里影响，始终都在。以后在 设置 → 今天的生活模板 里随时能改。</div>
    </div>` : `<div class="hint mb12">选中的生活模板会作为快捷卡片出现在「今天」页，改动立刻保存。左侧抽屉和「更多」里的全部模块不受影响。点模板名称可以直接跳进去。</div>`}

    <div class="row wrap mb12" style="gap:8px;align-items:center">
      <button type="button" class="btn sm" id="tplAll">全选</button>
      <button type="button" class="btn sm" id="tplNone">全不选</button>
      <span class="hint">已选 <b id="tplCount">${sel.size}</b> / ${TEMPLATES.length} 项</span>
    </div>

    ${groupsHtml}

    <div class="row wrap mt12" style="gap:8px">
      <button type="button" class="btn primary" id="tplDone">${onboarding ? '完成，开始使用' : '完成'}</button>
      ${onboarding ? '<button type="button" class="btn sm" id="tplBaseOnly">今天先不放这些</button>' : ''}
    </div>
    <div class="hint" style="text-align:center;margin-top:12px">${onboarding ? '基础功能（今天 / 任务 / 笔记 / 更多 / 设置）一定会在；这里只选其他生活模板要不要出现在「今天」。' : '这些只是「今天」页的快捷卡片；全部模块在左侧抽屉和「更多」里始终都能找到。'}</div>
  `;

  const countEl = root.querySelector('#tplCount');
  const persist = () => {
    store.update(d => { d.settings.mobileTemplates = [...sel]; });
    if (countEl) countEl.textContent = String(sel.size);
    window.dispatchEvent(new Event('wb:templates-changed'));
  };
  root.querySelectorAll('[data-tsw]').forEach(cb => cb.addEventListener('change', () => {
    const k = cb.dataset.tsw;
    if (cb.checked) sel.add(k); else sel.delete(k);
    persist();
  }));
  root.querySelectorAll('[data-tgoto]').forEach(b => b.addEventListener('click', () => {
    location.hash = b.dataset.tgoto;
  }));
  const allBtn = root.querySelector('#tplAll');
  if (allBtn) allBtn.addEventListener('click', () => {
    TEMPLATES.forEach(t => sel.add(t.key));
    root.querySelectorAll('[data-tsw]').forEach(cb => { cb.checked = true; });
    persist();
  });
  const noneBtn = root.querySelector('#tplNone');
  if (noneBtn) noneBtn.addEventListener('click', () => {
    sel.clear();
    root.querySelectorAll('[data-tsw]').forEach(cb => { cb.checked = false; });
    persist();
  });
  root.querySelector('#tplDone').addEventListener('click', () => {
    store.update(d => {
      d.settings.mobileTemplates = [...sel];
      if (onboarding) d.settings.mobileOnboarded = true;
    });
    window.dispatchEvent(new Event('wb:templates-changed'));
    if (onboarding) {
      window.dispatchEvent(new Event('wb:onboarded'));
      toast('已保存，开始使用', 'ok');
      location.hash = window.__wbCloudWanted ? '#/system' : '#/home';
    } else {
      toast('已保存', 'ok');
      location.hash = '#/system';
    }
  });
  const baseOnly = root.querySelector('#tplBaseOnly');
  if (baseOnly) baseOnly.addEventListener('click', () => {
    sel.clear();
    store.update(d => { d.settings.mobileTemplates = []; d.settings.mobileOnboarded = true; });
    window.dispatchEvent(new Event('wb:templates-changed'));
    window.dispatchEvent(new Event('wb:onboarded'));
    toast('今天先不放生活模板，以后可在设置里加', 'ok', 2800);
    location.hash = window.__wbCloudWanted ? '#/system' : '#/home';
  });
}
