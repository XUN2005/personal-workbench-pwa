/* 自然语言快添解析：纯本地、无依赖、无网络。
   输入一句话，拆出：标题 / 截止日 / 重复 / 优先级 / 项目。
   不认识的词原样留在标题里（不吞字）。 */

const CN = { '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
const WD = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };

function toNum(s) {
  const t = String(s || '').trim();
  if (/^\d+$/.test(t)) return Number(t);
  if (t === '十') return 10;
  if (t.length >= 2 && t.includes('十')) {
    const parts = t.split('十');
    return (parts[0] ? (CN[parts[0]] || 0) : 1) * 10 + (parts[1] ? (CN[parts[1]] || 0) : 0);
  }
  return CN[t];
}

function pad(n) { return String(n).padStart(2, '0'); }
function fmt(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null;
}
export function localToday() { return fmt(new Date()); }
function addDays(base, n) { const d = parseDay(base); d.setDate(d.getDate() + n); return fmt(d); }
function isoWd(date) { const w = parseDay(date).getDay(); return w === 0 ? 7 : w; }

/* fn 返回 false 表示这次不消费（比如数字不合法），文字原样保留 */
function takeFirst(s, re, fn) {
  const m = re.exec(s);
  if (!m) return s;
  if (fn(m) === false) return s;
  return s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
}

export function parseQuickAdd(input, opts = {}) {
  const raw = String(input || '').trim();
  const base = opts.today || localToday();
  const projects = Array.isArray(opts.projects) ? opts.projects : [];
  const res = {
    raw, title: raw, due: '', repeat: 'none', repeatDay: null, repeatN: null, repeatDays: [],
    priority: 'normal', project: '', projectId: ''
  };
  if (!raw) return res;
  let s = raw;

  /* 1. 项目：#项目名 / @项目名（只认已存在的项目；认不出的留给标题） */
  s = s.replace(/[#＃@]([^\s#＃@，。；;,!?！？]{1,24})/g, (all, name) => {
    const key = name.toLowerCase();
    const p = projects.find(x => String(x.name || '').trim().toLowerCase() === key) ||
      (key.length >= 2 ? projects.find(x => String(x.name || '').trim().toLowerCase().startsWith(key)) : null);
    if (!p) return all;
    if (!res.projectId) { res.projectId = p.id; res.project = p.name; }
    return ' ';
  });

  /* 2. 优先级 */
  const hiRe = /!!|！高|！重要|！紧急|!高|!重要|!紧急|!high|!p1|!1/i;
  const loRe = /！普通|!普通|!normal|!p0|!0|!低|！低/i;
  if (hiRe.test(s)) {
    res.priority = 'high';
    s = s.replace(new RegExp(hiRe.source, 'gi'), ' ');
  } else if (loRe.test(s)) {
    s = s.replace(new RegExp(loRe.source, 'gi'), ' ');
  }

  /* 3. 重复 */
  if (res.repeat === 'none') {
    s = takeFirst(s, /每\s*([0-9零一二两三四五六七八九十]+)\s*天(?:一次)?/, m => {
      const n = toNum(m[1]);
      if (!Number.isFinite(n) || n < 1) return false;
      res.repeat = 'everyN'; res.repeatN = Math.min(999, Math.floor(n)); return true;
    });
  }
  if (res.repeat === 'none') {
    s = takeFirst(s, /每(?:个)?月\s*([0-9一二两三四五六七八九十]+)\s*[号日]/, m => {
      const n = toNum(m[1]);
      if (!Number.isFinite(n) || n < 1 || n > 31) return false;
      res.repeat = 'monthly'; res.repeatDay = Math.floor(n); return true;
    });
  }
  if (res.repeat === 'none') {
    s = takeFirst(s, /每(?:个)?月/, () => { res.repeat = 'monthly'; res.repeatDay = Number(base.slice(8, 10)); return true; });
  }
  if (res.repeat === 'none') {
    s = takeFirst(s, /每(?:周|星期)\s*([一二三四五六日天])/, m => {
      if (!WD[m[1]]) return false;
      res.repeat = 'days'; res.repeatDays = [WD[m[1]]]; return true;
    });
  }
  if (res.repeat === 'none') {
    s = takeFirst(s, /每(?:个)?工作日/, () => { res.repeat = 'weekday'; return true; });
  }
  if (res.repeat === 'none') {
    s = takeFirst(s, /每(?:周|星期)/, () => { res.repeat = 'weekly'; return true; });
  }
  if (res.repeat === 'none') {
    s = takeFirst(s, /每(?:一)?天|每日/, () => { res.repeat = 'daily'; return true; });
  }

  /* 4. 截止日：相对词优先，再周几、月底、具体日期 */
  let due = '';
  const setDue = v => { if (!v || due) return false; due = v; return true; };
  if (!due) s = takeFirst(s, /大后天/, () => setDue(addDays(base, 3)));
  if (!due) s = takeFirst(s, /后天/, () => setDue(addDays(base, 2)));
  if (!due) s = takeFirst(s, /明天|明日|明晚|明早/, () => setDue(addDays(base, 1)));
  if (!due) s = takeFirst(s, /今天|今日|今晚/, () => setDue(base));
  if (!due) s = takeFirst(s, /([0-9一二两三四五六七八九十]+)\s*天(?:之)?后/, m => {
    const n = toNum(m[1]);
    if (!Number.isFinite(n) || n < 0) return false;
    return setDue(addDays(base, n));
  });
  if (!due) s = takeFirst(s, /下(?:周|星期)\s*([一二三四五六日天])/, m => {
    const target = WD[m[1]];
    if (!target) return false;
    const cur = isoWd(base);
    const toNextMon = ((1 - cur + 7) % 7) || 7;
    return setDue(addDays(base, toNextMon + target - 1));
  });
  if (!due) s = takeFirst(s, /(?:本|这)(?:周|星期)\s*([一二三四五六日天])/, m => {
    const target = WD[m[1]];
    if (!target) return false;
    return setDue(addDays(base, target - isoWd(base)));
  });
  if (!due) s = takeFirst(s, /(?:周|星期)\s*([一二三四五六日天])/, m => {
    const target = WD[m[1]];
    if (!target) return false;
    return setDue(addDays(base, (target - isoWd(base) + 7) % 7));
  });
  if (!due) s = takeFirst(s, /月底|月末/, () => {
    const d = parseDay(base);
    return setDue(fmt(new Date(d.getFullYear(), d.getMonth() + 1, 0)));
  });
  if (!due) s = takeFirst(s, /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/, m => {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
    if (isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return false;
    return setDue(fmt(d));
  });
  if (!due) s = takeFirst(s, /(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]/, m => {
    const mo = Number(m[1]), da = Number(m[2]);
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return false;
    const year = parseDay(base).getFullYear();
    const d = new Date(year, mo - 1, da, 12);
    if (d.getMonth() !== mo - 1 || d.getDate() !== da) return false;
    let v = fmt(d);
    if (v < base) v = fmt(new Date(year + 1, mo - 1, da, 12));
    return setDue(v);
  });

  /* 5. 任务只有日期没有时间：有日期/重复信息时顺手去掉时间段词 */
  if (due || res.repeat !== 'none') s = s.replace(/上午|下午|中午|晚上|早晨|早上|傍晚/g, ' ');

  /* 6. 收尾清理 */
  s = s.replace(/\s+/g, ' ').replace(/^[\s，,。.;；、:：\-]+|[\s，,。.;；、:：\-]+$/g, '').trim();
  res.title = s || raw;
  res.due = due;
  return res;
}
