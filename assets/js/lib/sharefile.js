/* 导出文本文件：Android 里写到缓存目录再调系统分享；浏览器里直接下载 */
export const capPlugins = () => (window.Capacitor && window.Capacitor.Plugins) || {};

export function b64OfText(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin);
}

export async function shareTextFile(name, text, mime) {
  const { Filesystem: Fs, Share } = capPlugins();
  if (Fs && Share) {
    try {
      const w = await Fs.writeFile({ path: name, data: b64OfText(text), directory: 'CACHE', recursive: true });
      await Share.share({ title: name, files: [w.uri] });
      return true;
    } catch (e) { /* 落到下载 */ }
  }
  /* 手机浏览器 / PWA（iOS Safari 等）：优先用系统分享面板把文件发出去；桌面或分享不可用时落到下载 */
  try {
    const touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || navigator.standalone === true;
    if (touch && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      const file = new File([text], name, { type: mime || 'text/plain' });
      const can = typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
      if (can) { await navigator.share({ files: [file], title: name }); return true; }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return true;   // 用户取消分享，不再触发下载
  }
  try {
    const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    return true;
  } catch (e) { return false; }
}
