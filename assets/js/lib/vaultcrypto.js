/* 密码库加密：WebCrypto（AES-256-GCM + PBKDF2-SHA256），全部在本机完成，不联网。
   主密码不保存、不上传；忘记主密码 = 无法解密（除非有旧备份）。 */
const ENC = new TextEncoder();
const DEC = new TextDecoder();
const ITER = 210000;

function hasCrypto() {
  return !!(typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle && globalThis.crypto.getRandomValues);
}

export function supported() { return hasCrypto(); }

function b64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function unb64(str) {
  const bin = atob(String(str || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(password, salt, iter) {
  const baseKey = await crypto.subtle.importKey('raw', ENC.encode(String(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptVault(entries, password) {
  if (!hasCrypto()) throw new Error('当前环境不支持 WebCrypto，无法加密');
  if (!password || String(password).length < 8) throw new Error('主密码至少 8 位');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITER);
  const plain = ENC.encode(JSON.stringify(Array.isArray(entries) ? entries : []));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return {
    v: 1, salt: b64(salt), iv: b64(iv), data: b64(ct), iter: ITER,
    count: Array.isArray(entries) ? entries.length : 0
  };
}

export async function decryptVault(blob, password) {
  if (!hasCrypto()) throw new Error('当前环境不支持 WebCrypto，无法解密');
  if (!blob || typeof blob !== 'object' || !blob.salt || !blob.iv || !blob.data) throw new Error('密码库数据不完整');
  const salt = unb64(blob.salt);
  const iv = unb64(blob.iv);
  const ct = unb64(blob.data);
  const iter = Math.max(10000, Math.min(2000000, Number(blob.iter) || ITER));
  const key = await deriveKey(password, salt, iter);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  const arr = JSON.parse(DEC.decode(plain));
  return Array.isArray(arr) ? arr.filter(x => x && typeof x === 'object') : [];
}
