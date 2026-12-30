import * as store from './store.js';

/* 每日收尾记录：{ 'YYYY-MM-DD': { mood, note, shutdownAt } } */
export const MOODS = [
  { v: '低落', e: '😔' },
  { v: '平静', e: '😐' },
  { v: '不错', e: '🙂' },
  { v: '开心', e: '😄' },
  { v: '很棒', e: '🤩' }
];

export function all() {
  const j = store.load().journal;
  return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
}

export function get(date) {
  const e = all()[date];
  return e && typeof e === 'object' ? e : null;
}

export function has(date) { return !!get(date); }

export function set(date, data) {
  store.update(d => {
    if (!d.journal || typeof d.journal !== 'object' || Array.isArray(d.journal)) d.journal = {};
    d.journal[date] = Object.assign({}, d.journal[date] || {}, data || {});
  });
}

export function moodEmoji(v) {
  const m = MOODS.find(x => x.v === v);
  return m ? m.e : '';
}

export function entriesBetween(from, to) {
  const out = [];
  const j = all();
  for (const k of Object.keys(j).sort()) {
    if (k >= from && k <= to) out.push({ date: k, ...j[k] });
  }
  return out;
}
