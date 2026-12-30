/* 应用更新（手机版 PWA）：
   - 检查网站根目录的 update.json，与 version.js 里的 APP_VERSION 比较
   - 更新前：把当前数据 + 资料库文件存一份本机快照（IndexedDB wb-updates）；已配置云同步时再做一次合并同步（只合并，不覆盖云端）
   - 更新：在线时刷新页面（Service Worker 网络优先，会拿到新版本文件）；更新的只是程序文件，不动 wb.data.v1 / wb-files / wb.cloud.v1
   - 更新后：检查本机数据可读；异常时提示到 设置 → 关于 里手动恢复更新前快照
   - 恢复：手动把快照写回本机（数据和资料库文件）；不自动覆盖 */

import * as store from './store.js';
import * as cloud from './cloud-sync.js';
import * as att from './attachments.js';
import { APP_VERSION, BUILD_TIME } from '../version.js';

export const META_KEY = 'wb.update.v1';
const SNAP_DB = 'wb-updates';
const SNAP_STORE = 'snaps';
const SNAP_KEY = 'preupdate';
const SNAP_PREV = 'preupdate-prev';

const DEFAULT_META = {
  lastCheckAt: 0,
  lastRemote: '',
  lastAvailable: false,
  lastNotes: [],
  lastError: '',
  pending: null,
  lastSnapshotAt: 0,
  lastSnapshotFrom: '',
  lastSnapshotAtts: 0,
  lastSnapshotSkipped: 0,
  lastCloudOk: false,
  lastCloudError: '',
  lastResult: null,
  lastRestoreAt: 0
};

export function getMeta() {
  let raw = null;
  try { raw = localStorage.getItem(META_KEY); } catch (e) { /* 忽略 */ }
  let obj = {};
  try { obj = raw ? JSON.parse(raw) : {}; } catch (e) { obj = {}; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) obj = {};
  return Object.assign({}, DEFAULT_META, obj);
}

export function saveMeta(patch) {
  const m = Object.assign(getMeta(), patch || {});
  try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (e) { /* 忽略 */ }
  return m;
}

export function clearMeta() {
  try { localStorage.removeItem(META_KEY); } catch (e) { /* 忽略 */ }
}

export function currentVersion() { return APP_VERSION; }
export function currentBuild() { return BUILD_TIME; }
export function isNativeApp() {
  return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
}

/* ---------- 本机快照存储（IndexedDB） ---------- */
function openSnapDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SNAP_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SNAP_STORE)) db.createObjectStore(SNAP_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('本机快照存储不可用'));
  });
}
async function snapPut(key, val) {
  const db = await openSnapDb();
  return new Promise((res, rej) => {
    const tx = db.transaction(SNAP_STORE, 'readwrite');
    tx.objectStore(SNAP_STORE).put(val, key);
    tx.oncomplete = () => { db.close(); res(true); };
    tx.onerror = () => { db.close(); rej(tx.error || new Error('快照保存失败')); };
  });
}
async function snapGet(key) {
  const db = await openSnapDb();
  return new Promise((res, rej) => {
    const tx = db.transaction(SNAP_STORE, 'readonly');
    const r = tx.objectStore(SNAP_STORE).get(key);
    r.onsuccess = () => { db.close(); res(r.result || null); };
    r.onerror = () => { db.close(); rej(r.error || new Error('读取快照失败')); };
  });
}
async function snapDel(key) {
  try {
    const db = await openSnapDb();
    await new Promise((res) => {
      const tx = db.transaction(SNAP_STORE, 'readwrite');
      tx.objectStore(SNAP_STORE).delete(key);
      tx.oncomplete = () => { db.close(); res(true); };
      tx.onerror = () => { db.close(); res(false); };
    });
  } catch (e) { /* 忽略 */ }
}

export async function clearSnapshots() {
  await snapDel(SNAP_KEY);
  await snapDel(SNAP_PREV);
}

export async function snapshotInfo() {
  const m = getMeta();
  if (!m.lastSnapshotAt) return null;
  return { at: m.lastSnapshotAt, from: m.lastSnapshotFrom, attachments: m.lastSnapshotAtts, skipped: m.lastSnapshotSkipped, cloudOk: m.lastCloudOk, cloudError: m.lastCloudError };
}

/* ---------- 版本比较（0.9.0 / 1.2.3：只比较前三段数字） ---------- */
export function compareVersions(a, b) {
  const pa = String(a || '0').split(/[.\-+]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').split(/[.\-+]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/* 检查更新：读站点根目录的 update.json（由 build-www.mjs 根据 package.json 生成） */
export async function checkForUpdate({ silent = false } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (!silent) throw new Error('当前没有联网，请联网后再检查更新');
    return null;
  }
  let res;
  try {
    res = await fetch('./update.json?ts=' + Date.now(), { cache: 'no-store' });
  } catch (e) {
    if (!silent) throw new Error('连不上更新服务器（网络不可用），请稍后再试');
    return null;
  }
  if (!res.ok) {
    if (!silent) throw new Error('检查更新失败（HTTP ' + res.status + '）');
    return null;
  }
  let json = null;
  try { json = await res.json(); } catch (e) { json = null; }
  if (!json || !json.version) {
    if (!silent) throw new Error('更新文件格式不对');
    return null;
  }
  const available = compareVersions(json.version, APP_VERSION) > 0;
  const info = {
    available,
    current: APP_VERSION,
    remote: String(json.version),
    build: json.build || '',
    notes: Array.isArray(json.notes) ? json.notes : [],
    checkedAt: Date.now()
  };
  saveMeta({ lastCheckAt: info.checkedAt, lastRemote: info.remote, lastAvailable: available, lastNotes: info.notes, lastError: '' });
  return info;
}

/* 上次检查结果（用于自动检查后直接显示红点 / 设置页状态） */
export function cachedUpdateInfo() {
  const m = getMeta();
  return {
    available: !!m.lastAvailable && compareVersions(m.lastRemote, APP_VERSION) > 0,
    current: APP_VERSION,
    remote: m.lastRemote || '',
    notes: Array.isArray(m.lastNotes) ? m.lastNotes : [],
    checkedAt: m.lastCheckAt || 0
  };
}

/* 收集全部资料库文件（更新前快照不设 24MB 上限；失败的单个数一下） */
async function collectAllAttachments() {
  const meta = store.load().files || [];
  const list = [];
  let skipped = 0;
  for (const f of meta) {
    try {
      const blob = await att.get(f.id);
      if (!blob) { skipped++; continue; }
      const b64 = await att.blobToBase64(blob);
      list.push({ id: f.id, name: f.name || '', type: f.type || blob.type || '', data: b64 });
    } catch (e) { skipped++; }
  }
  return { list, skipped };
}

/* 更新前本机快照：数据 + 资料库文件；保留最近两份（preupdate / preupdate-prev） */
export async function localSnapshotNow() {
  const data = JSON.parse(JSON.stringify(store.load()));
  const atts = await collectAllAttachments();
  const snap = { at: Date.now(), from: APP_VERSION, data, attachments: atts.list, skipped: atts.skipped };
  let prev = null;
  try { prev = await snapGet(SNAP_KEY); } catch (e) { prev = null; }
  if (prev) { try { await snapPut(SNAP_PREV, prev); } catch (e) { /* 旧快照留不住不影响本次 */ } }
  await snapPut(SNAP_KEY, snap);
  saveMeta({ lastSnapshotAt: snap.at, lastSnapshotFrom: APP_VERSION, lastSnapshotAtts: atts.list.length, lastSnapshotSkipped: atts.skipped });
  return { at: snap.at, attachments: atts.list.length, skipped: atts.skipped };
}

/* 手动恢复更新前快照：把快照写回本机（默认取最近一份；preupdate-prev 为更早一份） */
export async function restoreSnapshot(which = 'latest') {
  const snap = await snapGet(which === 'prev' ? SNAP_PREV : SNAP_KEY);
  if (!snap || !snap.data || typeof snap.data !== 'object') throw new Error('没有可恢复的更新前快照');
  store.importAll(JSON.stringify({ __app: 'personal-workbench', version: 1, data: snap.data }));
  let n = 0;
  for (const a of (snap.attachments || [])) {
    if (!a || !a.id || !a.data) continue;
    try { await att.put(String(a.id), att.base64ToBlob(a.data, a.type || '')); n++; } catch (e) { /* 单个失败继续 */ }
  }
  saveMeta({ lastRestoreAt: Date.now() });
  return { at: snap.at, from: snap.from || '', attachments: n, skipped: snap.skipped || 0 };
}

/* 执行更新：检查 → 本机快照（必须成功）→ 云端合并（已配置时；失败不拦更新）→ 刷新页面拿新代码 */
export async function applyUpdate({ onStep } = {}) {
  const step = msg => { try { if (onStep) onStep(msg); } catch (e) { /* 忽略 */ } };
  if (isNativeApp()) throw new Error('当前是 Android 安装包版本：请安装新版 APK 覆盖安装（数据会保留）');
  if (navigator.onLine === false) throw new Error('当前没有联网，请联网后再更新');
  step('检查新版本…');
  const info = await checkForUpdate();
  if (!info || !info.available) throw new Error('已经是最新版本，不需要更新');
  const target = info.remote;
  step('保存更新前本机快照…');
  let snap;
  try { snap = await localSnapshotNow(); }
  catch (e) { throw new Error('更新前快照保存失败，已取消更新：' + ((e && e.message) || e)); }
  let cloudOk = false, cloudErr = '';
  const cfg = cloud.loadConfig();
  if (cloud.isConfigured(cfg)) {
    step('合并同步到云端…');
    try { await cloud.cloudSync('merge'); cloudOk = true; }
    catch (e) { cloudErr = (e && e.message) || String(e); }
  } else {
    cloudErr = '未配置云同步';
  }
  saveMeta({ pending: { from: APP_VERSION, to: target, at: snap.at, cloudOk, cloudErr }, lastCloudOk: cloudOk, lastCloudError: cloudErr });
  step('正在更新到 ' + target + '…');
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.update) { try { await reg.update(); } catch (e) { /* 刷新时网络优先仍可拿到新文件 */ } }
    }
  } catch (e) { /* 忽略 */ }
  setTimeout(() => { location.reload(); }, 400);
  return { target, snapshotAt: snap.at, cloudOk, cloudErr };
}

/* 更新完成后的校验：新版页面加载时调用。返回 { updated, from, to, ok } 或 { stillOld } 或 null */
export function verifyAfterUpdate() {
  const m = getMeta();
  const p = m.pending;
  if (!p) return null;
  const installed = compareVersions(APP_VERSION, p.to) >= 0;
  if (!installed) {
    const now = Date.now();
    if (!m.pending.notifiedAt || now - m.pending.notifiedAt > 10 * 60 * 1000) {
      saveMeta({ pending: Object.assign({}, p, { notifiedAt: now }) });
      return { stillOld: true, current: APP_VERSION, pending: p };
    }
    return null;
  }
  let ok = false;
  let err = '';
  try {
    const raw = localStorage.getItem('wb.data.v1');
    if (raw) { const obj = JSON.parse(raw); ok = !!(obj && typeof obj === 'object' && !Array.isArray(obj)); }
  } catch (e) { err = (e && e.message) || String(e); }
  const result = { from: p.from, to: APP_VERSION, at: Date.now(), ok, cloudOk: !!p.cloudOk, cloudErr: p.cloudErr || '', error: err };
  saveMeta({ pending: null, lastResult: result });
  return Object.assign({ updated: true }, result);
}
