const KEY = 'wb.data.v1';

const DEFAULT = {
  vault: [],
  projects: [],
  study: [],
  skills: [],
  jots: [],
  habits: [],             // 习惯打卡：{ id, name, emoji, log: { 日期: true }, createdAt }
  ledger: [],             // 记账：{ id, type, amount, category, date, note, createdAt }
  books: [],              // 读书计划：{ id, title, author, status, totalPages, currentPage, rating, note }
  workouts: [],           // 健身记录：{ id, date, type, minutes, note, createdAt }
  cards: [],              // 闪卡：{ id, front, back, tag, level, due, ... }
  templates: [],          // 自定义公文模板：{ id, name, kind, body, createdAt, updatedAt }
  snippets: [],           // 素材库：{ id, title, content, tags, createdAt, updatedAt }
  worklog: [],            // 工作留痕：{ id, date, kind, title, note, createdAt }
  files: [],              // 资料库元数据（手机端）：{ id, name, type, size, addedAt }；文件本体在 IndexedDB
  notesDocs: [],          // 内置笔记库（正文存在 localStorage），漏了这个会导致恢复备份时丢笔记
  vaultCipher: null,      // 加密后的密码库：{ v, salt, iv, data, iter, count }；有它就不保存明文 vault
  journal: {},             // 每日收尾记录：{ 日期: { mood, note, shutdownAt } }
  health: { rules: [], logs: {}, settings: {} },
  notesUI: {
    recent: {}, recentOrder: [], lastNote: null, pendingOpen: null,
    slots: {
      work: { recent: {}, recentOrder: [], last: null, source: '' },
      know: { recent: {}, recentOrder: [], last: null, source: '' }
    }
  },
  settings: {
    clipboardClear: 15,
    theme: 'chenwu',
    themeAuto: false,      // 跟随系统深浅色（开着时忽略 theme）
    homeHealth: false,     // 首页默认不显示健康环，避免被同事看到
    homeStudy: true,
    homeNotes: true,
    privacy: false,        // 隐私模式：隐藏密码 / 健康 / 随手记
    notesSlot: 'work',
    accent: '',           // 自定义主色（留空=用主题原色）
    autoBackup: true,     // 数据变动后自动写一份 JSON 到中间文件目录
    lastAutoBackup: 0,    // 上次自动备份的时间戳
    shutdownReminder: false,  // 到点用系统通知提醒收尾（桌面版）
    shutdownTime: "18:30",    // 收尾提醒时间
    lastShutdownNotify: "",   // 上次发提醒的日期：一天只提醒一次
    taskReminder: false,      // 每天提醒到期 / 逾期任务（桌面版）
    taskReminderTime: "09:00",
    lastTaskNotify: "",
    autoLockMin: 0,           // 空闲多少分钟后锁屏（0=不自动锁）；配合 PIN 使用
    pinSalt: "",
    pinHash: "",
    securityAck: false,       // 是否已经看过「请勿存放涉密内容」的提示
    mobileOnboarded: false,   // 手机端：首次引导（PIN 询问 + 模板选择）是否走完
    pinAsked: false,          // 手机端：首次启动是否已经问过「要不要设置 PIN」（与模板引导分开记，升级后也会问一次）
    mobileTemplates: null,    // 手机端：启用的可选模板 key 数组；null = 全部启用
    materialUnit: "",         // 材料模板回填：单位名称
    materialCall: "各位同志",  // 材料模板回填：称谓
    noteTaskKeys: [],         // 已经从笔记 - [ ] 转成任务的行，避免重复转
    goals: { water: 6, move: 5, eye: 8 },   // 每日健康目标：杯 / 次 / 次
    // 目录绝对路径：浏览器 FSA 只能拿到文件夹名，拿不到路径，需要手动填写
    dirPaths: { work: '', know: '', runtime: '' }
  }
};

let cache = null;

function deepMerge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const k of Object.keys(patch || {})) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function load() {
  if (cache) return cache;
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { }
  let obj = {};
  if (raw) { try { obj = JSON.parse(raw); } catch (e) { obj = {}; } }
  cache = deepMerge(DEFAULT, obj);
  return cache;
}

/* 另一个窗口（如全局快速记录）改了本地存储时，storage 监听者要用这个丢掉旧缓存 */
export function reload() {
  cache = null;
  return load();
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(load()));
    // 通知自动备份等监听者；高频调用，保持轻量
    try { window.dispatchEvent(new CustomEvent('wb:saved')); } catch {}
    return true;
  } catch (e) {
    // 多半是本地存储写满：告诉界面一声，别让用户以为存上了
    console.error(e);
    try { window.dispatchEvent(new CustomEvent('wb:storage-error')); } catch {}
    return false;
  }
}

export function slice(name) { return load()[name]; }

export function settings() { return load().settings; }

export function setSetting(k, v) { return update(d => { d.settings[k] = v; }); }

/* 密码库条目的数量：加密后只存 count，不为了显示个数去解密 */
export function vaultCount() {
  const d = load();
  const c = d.vaultCipher;
  if (c && typeof c === "object" && typeof c.count === "number") return Math.max(0, Math.floor(c.count));
  return Array.isArray(d.vault) ? d.vault.length : 0;
}

/* 笔记两个槽位各自的最近浏览记录 */
export function notesSlotUI(slot = 'work') {
  const ui = load().notesUI;
  ui.slots = ui.slots || {};
  if (!ui.slots[slot]) ui.slots[slot] = { recent: {}, recentOrder: [], last: null, source: '' };
  const s = ui.slots[slot];
  s.recent = s.recent || {};
  s.recentOrder = s.recentOrder || [];
  return s;
}

export function commitNotesSlot(slot) { save(); return notesSlotUI(slot); }

export function update(fn) {
  const d = load();
  fn(d);
  save();
  return d;
}

export function exportAll() {
  return JSON.stringify({ __app: 'personal-workbench', version: 1, exportedAt: new Date().toISOString(), data: load() }, null, 2);
}

/* 只收认识的字段，类型不对就丢掉：坏备份不该把整个工作台搞崩 */
export function importAll(json) {
  const obj = JSON.parse(json);
  const data = obj && obj.data ? obj.data : obj;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('不是工作台的备份文件');
  // 至少得认出一个工作台字段：否则随便一个 json 恢复后会把整个库清成默认值
  if (!Object.keys(DEFAULT).some(k => k in data)) throw new Error('不是工作台的备份文件（没有可识别的数据字段）');
  const safe = {};
  for (const k of Object.keys(DEFAULT)) {
    if (!(k in data)) continue;
    const v = data[k];
    if (Array.isArray(DEFAULT[k])) {
      if (Array.isArray(v)) safe[k] = v.filter(x => x && typeof x === 'object');
    } else if (DEFAULT[k] && typeof DEFAULT[k] === 'object') {
      if (v && typeof v === 'object' && !Array.isArray(v)) safe[k] = v;
    } else {
      // 标量字段类型不对就丢掉（比如 settings 被换成一个字符串，deepMerge 后会让整页崩）
      if (v !== null && v !== undefined && typeof v === typeof DEFAULT[k]) safe[k] = v;
    }
  }
  // 嵌套结构也兜一层：health.rules 若被改成字符串，健康页 .map 会直接崩
  if (safe.health) {
    if (!Array.isArray(safe.health.rules)) safe.health.rules = [];
    if (!safe.health.logs || typeof safe.health.logs !== 'object' || Array.isArray(safe.health.logs)) safe.health.logs = {};
    if (!safe.health.settings || typeof safe.health.settings !== 'object' || Array.isArray(safe.health.settings)) safe.health.settings = {};
  }
  if (safe.notesUI && (!safe.notesUI.slots || typeof safe.notesUI.slots !== 'object' || Array.isArray(safe.notesUI.slots))) {
    safe.notesUI.slots = {};
  }
  if ("journal" in safe) {
    if (!safe.journal || typeof safe.journal !== "object" || Array.isArray(safe.journal)) {
      delete safe.journal;
    } else {
      // 只保留「日期 -> 对象」，坏备份不该把收尾页或周报搞崩
      const clean = {};
      for (const k of Object.keys(safe.journal)) {
        const v = safe.journal[k];
        if (v && typeof v === "object" && !Array.isArray(v)) clean[k] = v;
      }
      safe.journal = clean;
    }
  }
  if ("vaultCipher" in safe) {
    const c = safe.vaultCipher;
    const good = c && typeof c === "object" && !Array.isArray(c) &&
      typeof c.salt === "string" && typeof c.iv === "string" && typeof c.data === "string";
    if (!good) {
      delete safe.vaultCipher;
    } else {
      safe.vaultCipher = {
        v: 1,
        salt: c.salt,
        iv: c.iv,
        data: c.data,
        iter: Math.max(10000, Math.min(2000000, Number(c.iter) || 210000)),
        count: Math.max(0, Math.floor(Number(c.count) || 0))
      };
      // 加密库存在时不要再留着明文副本（避免导入的旧备份把明文悄悄带回本地存储）
      if (Array.isArray(safe.vault)) safe.vault = [];
    }
  }
  cache = deepMerge(DEFAULT, safe);
  if (!save()) {
    cache = null;         // 没写进去就别留在内存里假装成功
    throw new Error('本地存储写满，恢复没有生效');
  }
  return true;
}

export function download(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'absolute'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    ta.remove();
    return ok;
  }
}
