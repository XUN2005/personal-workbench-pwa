/* 云同步：把本机数据用同步密码加密后，存到 GitHub 私有仓库（Git Data API）
   - 配置（仓库 / 令牌 / 密码）单独放在 localStorage 的 wb.cloud.v1，不进入工作台数据，也不会被导出 / 互传 / 覆盖带走
   - 云端只保存加密后的密文（AES-GCM，密码为本机输入的同步密码）；令牌与密码不会发送到除 api.github.com 之外的任何地方
   - 合并模式：拉取云端 → mergeData 合并 → 应用资料库文件 → 若两边不一致则上传合并结果
   导出：cloudSync(mode) / loadConfig / saveConfig / clearConfig / isConfigured / isSyncing */

import * as store from './store.js';
import * as syncCore from './sync-core.js';
import * as att from './attachments.js';

export const CONFIG_KEY = 'wb.cloud.v1';
const API = 'https://api.github.com';
const MAX_ATTACH_B64 = 32 * 1024 * 1024;   // 与 JSON 备份一致：base64 合计上限（约 24MB 原始文件）

const DEFAULTS = {
  repo: 'XUN2005/personal-workbench-backup',
  branch: 'main',
  path: 'workbench-backup.json',
  token: '',
  pass: '',
  auto: true,
  lastSyncAt: 0,
  lastCommit: '',
  lastDataSig: '',
  lastAttSig: '',
  lastError: ''
};

let running = false;
export function isSyncing() { return running; }

export function loadConfig() {
  let raw = null;
  try { raw = localStorage.getItem(CONFIG_KEY); } catch (e) { /* 忽略 */ }
  let obj = {};
  try { obj = raw ? JSON.parse(raw) : {}; } catch (e) { obj = {}; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) obj = {};
  return Object.assign({}, DEFAULTS, obj);
}

export function saveConfig(patch) {
  const cfg = Object.assign(loadConfig(), patch || {});
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch (e) { /* 忽略 */ }
  return cfg;
}

export function clearConfig() {
  try { localStorage.removeItem(CONFIG_KEY); } catch (e) { /* 忽略 */ }
}

export function isConfigured(cfg) {
  cfg = cfg || loadConfig();
  return !!(cfg.repo && cfg.branch && cfg.path && cfg.token && cfg.pass && String(cfg.pass).length >= 6);
}

/* ---------- 配置码 / 配置链接：把仓库、分支、路径、访问令牌（不含同步密码）给另一台设备预填 ----------
   注意：配置码里含访问令牌，等于半把钥匙，只发给自己的设备；不要把配置链接发到群里 / 公开网页。
   链接用 # 后面的片段传（#/home?cloud=...），浏览器不会把 # 后的内容发给网站服务器。 */
export function buildConfigCode(cfg) {
  cfg = cfg || loadConfig();
  const part = { v: 1, repo: String(cfg.repo || ''), branch: String(cfg.branch || 'main'), path: String(cfg.path || 'workbench-backup.json'), token: String(cfg.token || '') };
  if (!part.repo || !part.token) throw new Error('还没有保存仓库和访问令牌，无法生成配置码');
  return syncCore.b64(new TextEncoder().encode(JSON.stringify(part)));
}

export function parseConfigCode(input) {
  let raw = String(input || '').trim();
  const m = raw.match(/[?&]cloud=([^&#\s]+)/);
  if (m) raw = decodeURIComponent(m[1]);
  if (!raw) throw new Error('配置码是空的');
  let obj = null;
  try { obj = JSON.parse(new TextDecoder().decode(syncCore.unb64(raw))); } catch (e) { obj = null; }
  if (!obj || obj.v !== 1) throw new Error('配置码无效（不是本 App 生成的）');
  const repo = String(obj.repo || '').trim();
  const branch = String(obj.branch || 'main').trim() || 'main';
  const path = String(obj.path || 'workbench-backup.json').trim() || 'workbench-backup.json';
  const token = String(obj.token || '').trim();
  if (repo.split('/').length !== 2 || !repo.split('/')[0] || !repo.split('/')[1]) throw new Error('配置码里的仓库格式不对');
  if (token.length < 20) throw new Error('配置码里没有有效的访问令牌');
  return { repo, branch, path, token };
}

export function applyConfigCode(input) {
  const p = parseConfigCode(input);
  saveConfig({ repo: p.repo, branch: p.branch, path: p.path, token: p.token });
  return p;
}

export function buildConfigLink(cfg) {
  const code = buildConfigCode(cfg);
  const base = location.origin + location.pathname;
  return base + '#/home?cloud=' + encodeURIComponent(code);
}

/* ---------- 轻量签名：判断本机数据 / 资料库清单是否变化（不读文件内容） ---------- */
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}
export function dataSignature(data) {
  try { return fnv1a(JSON.stringify(canon(skipLocalOnly(data || {})))); } catch (e) { return ''; }
}
export function attachSignature() {
  try {
    const files = Array.isArray(store.load().files) ? store.load().files : [];
    return fnv1a(files.map(f => [f && f.id, (f && f.name) || '', (f && f.size) || 0].join(':')).sort().join('|'));
  } catch (e) { return ''; }
}

/* ---------- GitHub API ---------- */
function repoApi(cfg, tail) {
  const parts = String(cfg.repo || '').split('/');
  const owner = parts[0] || '', name = parts[1] || '';
  return '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(name) + tail;
}
function branchPath(cfg) {
  const b = String(cfg.branch || 'main').replace(/^\/+|\/+$/g, '');
  return b.split('/').map(encodeURIComponent).join('/');
}
function normPath(p) { return String(p || 'workbench-backup.json').replace(/^\/+/, ''); }

async function gh(cfg, method, path, body) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: Object.assign({
        'Authorization': 'Bearer ' + cfg.token,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    });
  } catch (e) {
    throw new Error('连不上 GitHub（网络不可用或被拦截），请稍后再试');
  }
  let text = '';
  try { text = await res.text(); } catch (e) { /* 忽略 */ }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  if (!res.ok) {
    const raw = (json && json.message) || ('HTTP ' + res.status);
    let msg = raw;
    if (res.status === 401) msg = '令牌无效或已过期，请在 GitHub 重新生成后填入';
    else if (res.status === 403) msg = /rate limit|secondary/i.test(raw) ? 'GitHub 请求太频繁，请过几分钟再试' : '令牌权限不够（需要 Contents 读写）或仓库不可访问';
    else if (res.status === 404) msg = '找不到备份仓库 / 分支 / 文件，或令牌没有该仓库的权限';
    else if (res.status === 409 || res.status === 422) msg = '云端刚被另一台设备更新，请再同步一次';
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return json;
}

/* 只取当前 commit / tree，以及备份文件在 tree 里的条目（不下载内容） */
async function fetchRemoteMeta(cfg) {
  const ref = await gh(cfg, 'GET', repoApi(cfg, '/git/ref/heads/' + branchPath(cfg)));
  const commitSha = ref && ref.object && ref.object.sha;
  if (!commitSha) throw new Error('读取云端分支失败（请确认分支名）');
  const commit = await gh(cfg, 'GET', repoApi(cfg, '/git/commits/' + commitSha));
  const treeSha = commit && commit.tree && commit.tree.sha;
  if (!treeSha) throw new Error('读取云端仓库目录失败');
  const tree = await gh(cfg, 'GET', repoApi(cfg, '/git/trees/' + treeSha + '?recursive=1'));
  const want = normPath(cfg.path);
  const entry = (tree && Array.isArray(tree.tree) ? tree.tree : []).find(x => x && x.type === 'blob' && x.path === want);
  return { commitSha, treeSha, entry: entry || null };
}

function decodeBlob(blob) {
  const b64 = String((blob && blob.content) || '').replace(/\s+/g, '');
  if (!b64) throw new Error('云端备份内容为空');
  const bytes = syncCore.unb64(b64);
  return new TextDecoder().decode(bytes);
}

async function fetchRemoteEnvelope(cfg, entry) {
  const blob = await gh(cfg, 'GET', repoApi(cfg, '/git/blobs/' + entry.sha));
  let env = null;
  try { env = JSON.parse(decodeBlob(blob)); } catch (e) { throw new Error('云端备份文件损坏（不是有效的 JSON）'); }
  if (!env || env.__app !== 'personal-workbench' || env.cloud !== 1) throw new Error('云端这个文件不是本 App 的云同步备份');
  return env;
}

async function decryptEnvelope(env, pass) {
  let snap = null;
  try { snap = await syncCore.decryptJSON(env, pass); }
  catch (e) { throw new Error('同步密码不对，无法解密云端备份'); }
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) throw new Error('云端备份格式不对');
  return { data: (snap.data && typeof snap.data === 'object' && !Array.isArray(snap.data)) ? snap.data : {}, attachments: Array.isArray(snap.attachments) ? snap.attachments : [] };
}

/* 上传快照：blob → tree → commit → 更新分支（不改写历史，force:false） */
async function uploadSnapshot(cfg, snapshot, meta, message) {
  const enc = await syncCore.encryptJSON(snapshot, cfg.pass);
  const env = { __app: 'personal-workbench', cloud: 1, v: 1, createdAt: new Date().toISOString(), salt: enc.salt, iv: enc.iv, data: enc.data, iter: enc.iter };
  const content = syncCore.b64(new TextEncoder().encode(JSON.stringify(env)));
  const blob = await gh(cfg, 'POST', repoApi(cfg, '/git/blobs'), { content, encoding: 'base64' });
  if (!blob || !blob.sha) throw new Error('上传备份文件失败');
  const tree = await gh(cfg, 'POST', repoApi(cfg, '/git/trees'), {
    base_tree: meta.treeSha,
    tree: [{ path: normPath(cfg.path), mode: '100644', type: 'blob', sha: blob.sha }]
  });
  if (!tree || !tree.sha) throw new Error('创建云端目录失败');
  const commit = await gh(cfg, 'POST', repoApi(cfg, '/git/commits'), {
    message: String(message || '个人工作台：云同步'),
    tree: tree.sha,
    parents: [meta.commitSha]
  });
  if (!commit || !commit.sha) throw new Error('创建云端提交失败');
  await gh(cfg, 'PATCH', repoApi(cfg, '/git/refs/heads/' + branchPath(cfg)), { sha: commit.sha, force: false });
  return commit.sha;
}

/* ---------- 资料库文件（与「数据与互传」一致） ---------- */
export async function collectAttachments() {
  const meta = store.load().files || [];
  const list = [];
  let total = 0, skipped = 0;
  for (const f of meta) {
    try {
      const blob = await att.get(f.id);
      if (!blob) { skipped++; continue; }
      const b64 = await att.blobToBase64(blob);
      if (total + b64.length > MAX_ATTACH_B64) { skipped++; continue; }
      list.push({ id: f.id, name: f.name || '', type: f.type || blob.type || '', data: b64 });
      total += b64.length;
    } catch (e) { skipped++; }
  }
  return { list, skipped };
}

async function applyAttachments(list, force) {
  let n = 0;
  for (const a of (Array.isArray(list) ? list : [])) {
    if (!a || !a.id || !a.data) continue;
    try {
      if (!force) {
        const existing = await att.get(String(a.id));
        if (existing) continue;   // 本机已有就不重复写
      }
      await att.put(String(a.id), att.base64ToBlob(a.data, a.type || ''));
      n++;
    } catch (e) { /* 单个失败继续 */ }
  }
  return n;
}

/* ---------- 合并规则去重：只在本地与云端都已知时比较资料库 id ---------- */
function localFileIds(data) {
  const files = Array.isArray(data && data.files) ? data.files : [];
  const out = new Set();
  for (const f of files) if (f && f.id != null) out.add(String(f.id));
  return out;
}
function sameJson(a, b) {
  try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
}
/* settings / notesUI 是「本机优先」的界面偏好（主题、PIN 提示、最近浏览等）：不参与「云端是否需要更新」的判断，
   否则两台设备的偏好不同会互相触发无意义的上传 */
function skipLocalOnly(data) {
  const out = Object.assign({}, data || {});
  delete out.settings;
  delete out.notesUI;
  return out;
}
/* 比较时忽略「同一批数据在数组里的先后顺序」：两台设备合并后本地顺序可能不同，
   但内容一致就不该再上传；否则会互相触发无意义的提交 */
function canon(v) {
  if (Array.isArray(v)) {
    const items = v.map(canon);
    const allId = items.every(x => x && typeof x === 'object' && !Array.isArray(x) && x.id != null);
    if (allId) items.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    return items;
  }
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = canon(v[k]);
    return out;
  }
  return v;
}
function sameData(a, b) {
  try { return JSON.stringify(canon(skipLocalOnly(a))) === JSON.stringify(canon(skipLocalOnly(b))); }
  catch (e) { return false; }
}

function finishOk(cfg, patch) {
  const local = store.load();
  saveConfig(Object.assign({
    lastSyncAt: Date.now(),
    lastDataSig: dataSignature(local),
    lastAttSig: attachSignature(),
    lastError: ''
  }, patch || {}));
}

/*
  mode: 'merge'（默认，双向合并） | 'pull-replace'（云端覆盖本机） | 'push-replace'（本机覆盖云端）
  返回：{ applied, uploaded, pulled, attachments, skipped, commit }
*/
export async function cloudSync(mode = 'merge') {
  if (running) throw new Error('正在同步，请稍候…');
  const cfg = loadConfig();
  if (!isConfigured(cfg)) throw new Error('请先填写仓库、访问令牌和同步密码（至少 6 位）并保存');
  running = true;
  try {
    const meta = await fetchRemoteMeta(cfg);
    const payload = {
      applied: false, uploaded: false, pulled: false,
      attachments: 0, skipped: 0, commit: meta.commitSha, mode
    };

    if (mode === 'push-replace') {
      const atts = await collectAttachments();
      if (atts.skipped) throw new Error('有 ' + atts.skipped + ' 个资料库文件读取失败或合计超过约 24MB，本次未上传，云端的旧备份保持不动');
      const snapshot = { data: JSON.parse(JSON.stringify(store.load())), attachments: atts.list, exportedAt: new Date().toISOString() };
      const sha = await uploadSnapshot(cfg, snapshot, meta, '个人工作台：本机覆盖云端（' + new Date().toISOString() + '）');
      finishOk(cfg, { lastCommit: sha });
      payload.uploaded = true; payload.attachments = atts.list.length; payload.commit = sha;
      return payload;
    }

    /* pull-replace 必须读到云端内容；merge 仅当云端 commit 与上次同步不同才下载 */
    const remoteChanged = !!meta.entry && (!cfg.lastCommit || cfg.lastCommit !== meta.commitSha);
    const mustFetch = mode === 'pull-replace' ? true : remoteChanged;
    let remote = null;
    let env = null;
    if (mustFetch) {
      if (!meta.entry) {
        if (mode === 'pull-replace') throw new Error('云端还没有备份文件，请先在手机上点「立即同步（合并）」上传一次');
      } else {
        env = await fetchRemoteEnvelope(cfg, meta.entry);
        remote = await decryptEnvelope(env, cfg.pass);
        payload.pulled = true;
      }
    }

    if (mode === 'pull-replace') {
      store.importAll(JSON.stringify({ __app: 'personal-workbench', version: 1, data: remote.data }));
      try { await att.clear(); } catch (e) { /* 忽略 */ }
      const n = await applyAttachments(remote.attachments, true);
      payload.applied = true; payload.attachments = n;
      finishOk(cfg, { lastCommit: meta.commitSha });
      return payload;
    }

    /* ---------- merge ---------- */
    if (remote) {
      const merged = syncCore.mergeData(store.load(), remote.data);
      if (!sameJson(merged, store.load())) {
        store.importAll(JSON.stringify({ __app: 'personal-workbench', version: 1, data: merged }));
        payload.applied = true;
      }
      const n = await applyAttachments(remote.attachments, false);
      payload.attachments = n;
    }

    /* 是否需要上传：云端没有文件 / 本地与云端数据不同 / 本地有云端没有的资料库 id / （未拉取时）本地签名变化 */
    const localData = store.load();
    let needPush = false;
    if (!meta.entry) needPush = true;
    else if (remote) {
      if (!sameData(localData, remote.data)) needPush = true;
      const rIds = new Set();
      for (const a of remote.attachments) if (a && a.id != null) rIds.add(String(a.id));
      for (const id of localFileIds(localData)) if (!rIds.has(id)) { needPush = true; break; }
    } else {
      needPush = dataSignature(localData) !== cfg.lastDataSig || attachSignature() !== cfg.lastAttSig;
    }

    if (needPush) {
      const atts = await collectAttachments();
      if (atts.skipped) throw new Error('有 ' + atts.skipped + ' 个资料库文件读取失败或合计超过约 24MB，本次未上传，云端备份保持不动');
      const snapshot = { data: JSON.parse(JSON.stringify(store.load())), attachments: atts.list, exportedAt: new Date().toISOString() };
      const sha = await uploadSnapshot(cfg, snapshot, meta, '个人工作台：云同步（' + new Date().toISOString() + '）');
      payload.uploaded = true; payload.attachments += atts.list.length; payload.commit = sha;
      finishOk(cfg, { lastCommit: sha });
    } else {
      finishOk(cfg, { lastCommit: meta.commitSha });
    }
    return payload;
  } catch (e) {
    const msg = (e && e.message) || String(e);
    saveConfig({ lastError: msg });
    const err = new Error(msg);
    err.status = e && e.status;
    throw err;
  } finally {
    running = false;
  }
}
