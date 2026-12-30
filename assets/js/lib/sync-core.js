/* 备份加密 / 设备互传：AES-GCM + 一次性密钥 / 密码；全部在本机完成 */
const ENC = new TextEncoder();
const DEC = new TextDecoder();
const ITER = 150000;
function hasCrypto() { return !!(typeof crypto !== 'undefined' && crypto.subtle && crypto.getRandomValues); }

export function b64(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < u.length; i += chunk) bin += String.fromCharCode.apply(null, u.subarray(i, i + chunk));
  return btoa(bin);
}
export function unb64(str) {
  const bin = atob(String(str || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function randomKey() { return crypto.getRandomValues(new Uint8Array(32)); }
export function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12))).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function deriveKey(password, salt, iter) {
  const baseKey = await crypto.subtle.importKey('raw', ENC.encode(String(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, baseKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function aesKey(raw) {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/* 用密码加密整个对象（导出备份用） */
export async function encryptJSON(obj, password) {
  if (!hasCrypto()) throw new Error('当前环境不支持 WebCrypto');
  if (!password || String(password).length < 6) throw new Error('密码至少 6 位');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITER);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, ENC.encode(JSON.stringify(obj)));
  return { salt: b64(salt), iv: b64(iv), data: b64(ct), iter: ITER };
}

export async function decryptJSON(blob, password) {
  if (!blob || !blob.salt || !blob.iv || !blob.data) throw new Error('加密备份数据不完整');
  const iter = Math.max(10000, Math.min(1000000, Number(blob.iter) || ITER));
  const key = await deriveKey(password, unb64(blob.salt), iter);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, key, unb64(blob.data));
  return JSON.parse(DEC.decode(pt));
}

/* 一次性密钥加密（设备互传）：返回 'ivB64.ctB64' 字符串 */
export async function encryptWithKey(obj, keyRaw) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(keyRaw);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, ENC.encode(JSON.stringify(obj)));
  return b64(iv) + '.' + b64(ct);
}

export async function decryptWithKey(payload, keyRaw) {
  const parts = String(payload || '').split('.');
  if (parts.length !== 2) throw new Error('同步数据格式不对');
  const key = await aesKey(keyRaw);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(parts[0]) }, key, unb64(parts[1]));
  return JSON.parse(DEC.decode(pt));
}

/* ---------- 合并规则：按 id 合并；同一条取时间戳较新的；删除不传播 ---------- */
const TIME_FIELDS = ['updatedAt', 'editedAt', 'diaryAt', 'shutdownAt', 'completedAt', 'doneAt', 'lastDone', 'lastReviewedAt', 'convertedAt', 'reviewedAt', 'createdAt', 'addedAt', 'at', 'date'];
function stamp(v) {
  let max = 0;
  const visit = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 3) return;
    if (Array.isArray(o)) { for (const x of o) visit(x, depth + 1); return; }
    for (const k of Object.keys(o)) {
      const x = o[k];
      if (TIME_FIELDS.includes(k)) {
        const n = typeof x === 'number' ? x : Date.parse(String(x));
        if (Number.isFinite(n)) max = Math.max(max, n);
      } else if (x && typeof x === 'object') visit(x, depth + 1);
    }
  };
  visit(v, 0);
  return max;
}
function mergeArrays(a, b) {
  const out = a.slice();
  const idx = new Map();
  out.forEach((x, i) => { if (x && typeof x === 'object' && x.id != null) idx.set(String(x.id), i); });
  for (const item of b) {
    if (!item || typeof item !== 'object' || item.id == null) {
      if (!out.some(x => JSON.stringify(x) === JSON.stringify(item))) out.push(item);
      continue;
    }
    const k = String(item.id);
    if (!idx.has(k)) { idx.set(k, out.length); out.push(item); continue; }
    const i = idx.get(k);
    const cur = out[i];
    let merged = stamp(item) > stamp(cur) ? item : cur;
    if (Array.isArray(cur.tasks) || Array.isArray(item.tasks)) merged = Object.assign({}, merged, { tasks: mergeArrays(cur.tasks || [], item.tasks || []) });
    if (Array.isArray(cur.modules) || Array.isArray(item.modules)) merged = Object.assign({}, merged, { modules: mergeArrays(cur.modules || [], item.modules || []) });
    if (cur.log || item.log) merged = Object.assign({}, merged, { log: Object.assign({}, cur.log || {}, item.log || {}) });
    out[i] = merged;
  }
  return out;
}
function mergeLogs(a, b) {
  const out = Object.assign({}, a);
  for (const d of Object.keys(b)) {
    const x = a[d], y = b[d];
    if (!x) { out[d] = y; continue; }
    if (y && typeof y === 'object' && x && typeof x === 'object') {
      const m = {};
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) m[k] = Math.max(Number(x[k]) || 0, Number(y[k]) || 0);
      out[d] = m;
    } else out[d] = y;
  }
  return out;
}
function mergePlain(a, b) {
  const out = Object.assign({}, a);
  for (const k of Object.keys(b)) if (out[k] === undefined || out[k] === null) out[k] = b[k];
  return out;
}

export function mergeData(local, remote) {
  const l = local && typeof local === 'object' ? local : {};
  const r = remote && typeof remote === 'object' ? remote : {};
  const out = Object.assign({}, l);
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
    const a = l[k], b = r[k];
    if (k === 'files') { out[k] = mergeArrays(Array.isArray(a) ? a : [], Array.isArray(b) ? b : []); continue; }   // 资料库元数据按 id 合并；文件本体随 attachments 传
    if (Array.isArray(a) || Array.isArray(b)) { out[k] = mergeArrays(Array.isArray(a) ? a : [], Array.isArray(b) ? b : []); continue; }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      if (k === 'journal') {
        const m = Object.assign({}, a);
        for (const d of Object.keys(b)) { const x = a[d], y = b[d]; m[d] = !x ? y : (stamp(y) > stamp(x) ? y : x); }
        out[k] = m; continue;
      }
      if (k === 'health') { out[k] = { rules: mergeArrays(a.rules || [], b.rules || []), logs: mergeLogs(a.logs || {}, b.logs || {}), settings: Object.assign({}, b.settings || {}, a.settings || {}) }; continue; }
      if (k === 'settings') { out[k] = Object.assign({}, b, a); continue; }   // 本机设置优先，缺的用对方补
      if (k === 'vaultCipher') { out[k] = a || b; continue; }
      if (k === 'notesUI') { out[k] = mergePlain(a, b); continue; }
      out[k] = Object.assign({}, b, a); continue;
    }
    if (a === undefined || a === null) out[k] = b; else out[k] = a;
  }
  return out;
}
