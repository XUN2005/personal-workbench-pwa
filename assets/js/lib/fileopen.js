/* 打开资料库里的文件（文件本体在 IndexedDB）：图片预览；其他走系统分享（WPS 等）；浏览器里降级为下载/新窗口 */
import * as store from './store.js';
import * as att from './attachments.js';
import { modal, toast } from './ui.js';

const capPlugins = () => (window.Capacitor && window.Capacitor.Plugins) || {};

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin);
}

async function openNative(name, blob) {
  const { Filesystem: Fs, Share } = capPlugins();
  if (!Fs || !Share) return false;
  const base64 = await blobToBase64(blob);
  const safe = String(name || 'file').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'file';
  const w = await Fs.writeFile({ path: 'files/' + safe, data: base64, directory: 'CACHE', recursive: true });
  await Share.share({ title: name, files: [w.uri] });
  return true;
}

export async function openStoredFile(fileId) {
  const f = (store.load().files || []).find(x => x.id === fileId);
  if (!f) { toast('这个文件已从资料库删除', 'warn'); return; }
  const blob = await att.get(f.id);
  if (!blob) { toast('文件内容已丢失（可能被清理过）', 'warn'); return; }
  const isImg = String(f.type || '').startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name || '');
  if (isImg) {
    const url = URL.createObjectURL(blob);
    modal({ title: f.name, wide: true, okText: '关闭', cancelText: '关闭', body: `<div style='text-align:center'><img src='${url}' style='max-width:100%;height:auto;border-radius:10px' alt=''></div>` });
    return;
  }
  try {
    const ok = await openNative(f.name, blob);
    if (ok) { toast('已打开系统分享面板，选择 WPS / 其他应用打开', 'ok'); return; }
  } catch (e) { /* 落到浏览器方式 */ }
  const url = URL.createObjectURL(blob);
  if (/pdf/i.test(f.type || f.name || '')) window.open(url, '_blank');
  else { const a = document.createElement('a'); a.href = url; a.download = f.name; a.click(); }
}