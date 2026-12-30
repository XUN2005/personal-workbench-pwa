/* 可选模板 = 能加到「今天」页的生活类模块（不含双链图谱）。
   只影响「今天」页的快捷卡片；左侧抽屉与「更多」里的全部模块始终都在。 */
export const TEMPLATES = [
  { key: 'habits', group: '生活', name: '习惯打卡', emoji: '🔥', desc: '每天勾一下，连着看', href: '#/habits' },
  { key: 'mood', group: '生活', name: '心情日记', emoji: '😊', desc: '记下这一天的心情', href: '#/mood' },
  { key: 'ledger', group: '生活', name: '记账', emoji: '💰', desc: '流水、月预算、CSV 导出', href: '#/ledger' },
  { key: 'books', group: '生活', name: '读书计划', emoji: '📚', desc: '想读 / 在读 / 已读与进度', href: '#/books' },
  { key: 'workouts', group: '生活', name: '健身记录', emoji: '🏃', desc: '跑步、力量、球类等打卡', href: '#/workouts' },
  { key: 'flashcards', group: '生活', name: '闪卡', emoji: '🃏', desc: '间隔复习，记住要点', href: '#/flashcards' },
  { key: 'health', group: '生活', name: '健康管理', emoji: '❤️', desc: '喝水 · 起身 · 护眼提醒', href: '#/health' }
];

export const GROUPS = ['生活'];

/* 当前选中的生活模板 key；mobileTemplates 为 null / 非数组时表示全部选中；旧版存下的无关 key 自动忽略 */
export function enabledTemplateKeys(st) {
  const all = TEMPLATES.map(t => t.key);
  if (!st || !Array.isArray(st.mobileTemplates)) return all;
  return st.mobileTemplates.filter(k => all.includes(k));
}

export function isTemplateOn(key, st) {
  if (!key || !TEMPLATES.some(t => t.key === key)) return true;
  return enabledTemplateKeys(st).includes(key);
}
