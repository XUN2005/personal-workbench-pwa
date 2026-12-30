import * as store from './store.js';
/* 空闲自动锁定 + PIN（本机哈希校验，WebCrypto PBKDF2-SHA256）。忘记 PIN 只是解不开界面，不会影响密码库主密码。 */
const ENC = new TextEncoder();
const ITER = 150000;
let lastActive = Date.now();
let locked = false;
let overlay = null;
let hooked = false;

function hasCrypto() {
  return !!(typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle && globalThis.crypto.getRandomValues);
}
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
async function derive(pin, salt, iter) {
  const baseKey = await crypto.subtle.importKey('raw', ENC.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, baseKey, 256);
  return new Uint8Array(bits);
}

export function hasPin() {
  const st = store.settings();
  return !!(st.pinHash && st.pinSalt);
}

export async function setPin(pin) {
  if (!hasCrypto()) throw new Error('当前环境不支持 WebCrypto');
  if (!/^\d{4,12}$/.test(String(pin))) throw new Error('PIN 需要 4~12 位数字');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await derive(pin, salt, ITER);
  store.update(d => { d.settings.pinSalt = b64(salt); d.settings.pinHash = b64(bits); });
}

export function clearPin() {
  store.update(d => { d.settings.pinSalt = ''; d.settings.pinHash = ''; });
  if (overlay) unlock();
}

export async function verifyPin(pin) {
  const st = store.settings();
  if (!st.pinHash || !st.pinSalt) return false;
  try {
    const bits = await derive(pin, unb64(st.pinSalt), ITER);
    const a = unb64(st.pinHash);
    if (a.length !== bits.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ bits[i];
    return diff === 0;
  } catch { return false; }
}

function bump() { if (!locked) lastActive = Date.now(); }

function showOverlay() {
  if (overlay) return;
  overlay = document.createElement('div');
  overlay.className = 'app-lock';
  overlay.innerHTML = `<div class='app-lock-card'>
    <div class='card-title' style='font-size:18px;margin-bottom:6px'>工作台已锁定</div>
    <div class='hint'>离开了一会儿，输入 PIN 继续使用</div>
    <input type='password' id='appLockPin' inputmode='numeric' maxlength='12' placeholder='PIN' autocomplete='off'>
    <div class='hint' id='appLockHint' style='color:var(--red);min-height:18px'></div>
    <button class='btn primary wide' id='appLockBtn'>解锁</button>
    <div class='hint mt12'>密码库也已重新上锁。忘记 PIN 可在设置里清除，密码库主密码不受影响。</div>
  </div>`;
  document.body.appendChild(overlay);
  const input = overlay.querySelector('#appLockPin');
  const btn = overlay.querySelector('#appLockBtn');
  const hint = overlay.querySelector('#appLockHint');
  const submit = async () => {
    const pin = input.value || '';
    if (!pin) return;
    btn.disabled = true;
    const ok = await verifyPin(pin);
    btn.disabled = false;
    if (!ok) { hint.textContent = 'PIN 不对'; input.select(); return; }
    unlock();
  };
  btn.addEventListener('click', submit);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  setTimeout(() => input.focus(), 50);
}

function lockNow() {
  if (locked || !hasPin()) return;
  locked = true;
  window.dispatchEvent(new Event('wb:lock-vault'));
  showOverlay();
}

function unlock() {
  locked = false;
  lastActive = Date.now();
  if (overlay) overlay.querySelectorAll('input').forEach(el => { el.value = ''; });
  if (overlay) { overlay.remove(); overlay = null; }
  window.dispatchEvent(new Event('wb:lock-released'));
}

function tick() {
  if (locked) return;
  const st = store.settings();
  if (!hasPin()) return;
  const min = Number(st.autoLockMin) || 0;
  if (min <= 0) return;
  if (Date.now() - lastActive >= min * 60000) lockNow();
}

export function init() {
  if (hooked) return;
  hooked = true;
  ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'input'].forEach(ev => window.addEventListener(ev, bump, { passive: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) bump(); });
  window.addEventListener('wb:lock-now', lockNow);
  setInterval(tick, 15000);
}
