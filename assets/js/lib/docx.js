/* 读 .docx：docx 就是一个 zip，取出 word/document.xml 解压后拿文本。
   用浏览器内置 DecompressionStream('deflate-raw')，不引入第三方库。 */
const SIG_ZIP_LOCAL = 0x04034b50;
const SIG_ZIP_CENTRAL = 0x02014b50;
const SIG_ZIP_EOCD = 0x06054b50;

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前系统不支持解压 .docx；请把 Word 另存为 .md / .txt 再导入，或升级系统 WebView');
  }
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function findEocd(dv, len) {
  const min = Math.max(0, len - 65557);
  for (let i = len - 22; i >= min; i--) {
    if (dv.getUint32(i, true) === SIG_ZIP_EOCD) return i;
  }
  return -1;
}

async function readZipEntry(zipBytes, dv, wantedName) {
  const len = zipBytes.length;
  const eocd = findEocd(dv, len);
  if (eocd < 0) throw new Error('不是有效的 docx 文件（找不到 zip 目录）');
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  for (let i = 0; i < count; i++) {
    if (off + 46 > len || dv.getUint32(off, true) !== SIG_ZIP_CENTRAL) break;
    const method = dv.getUint16(off + 10, true);
    const compSize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const commentLen = dv.getUint16(off + 32, true);
    const localOff = dv.getUint32(off + 42, true);
    const name = new TextDecoder('utf-8').decode(zipBytes.subarray(off + 46, off + 46 + nameLen));
    if (name === wantedName) {
      if (localOff + 30 > len || dv.getUint32(localOff, true) !== SIG_ZIP_LOCAL) throw new Error('docx 文件结构异常');
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const comp = zipBytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) return comp;
      if (method === 8) return await inflateRaw(comp);
      throw new Error('docx 使用了不支持的压缩方式');
    }
    off += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('这个 docx 里找不到正文（word/document.xml）');
}

function collectText(el, state) {
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType !== 1) continue;
    const ln = n.localName;
    if (ln === 't') { state.text += (n.textContent || ''); continue; }
    if (ln === 'tab') { state.text += '\t'; continue; }
    if (ln === 'br' || ln === 'cr') { state.text += '\n'; continue; }
    if (ln === 'delText' || ln === 'instrText') continue;
    collectText(n, state);
  }
}

function paragraphLine(p) {
  const state = { text: '' };
  collectText(p, state);
  const raw = state.text.replace(/\s+$/g, '');
  let prefix = '';
  const kids = [...p.children];
  const pPr = kids.find(c => c.localName === 'pPr');
  if (pPr) {
    const all = [...pPr.getElementsByTagName('*')];
    const styleEl = all.find(x => x.localName === 'pStyle');
    const style = styleEl ? (styleEl.getAttribute('w:val') || styleEl.getAttribute('val') || '') : '';
    if (/^(Heading1|Title)$/i.test(style)) prefix = '# ';
    else if (/^Heading2$/i.test(style)) prefix = '## ';
    else if (/^Heading3$/i.test(style)) prefix = '### ';
    else if (/^ListParagraph|^ListBullet|^ListNumber/i.test(style) || /list|bullet|number/i.test(style) || all.some(x => x.localName === 'numPr')) prefix = '- ';
  }
  return prefix + raw;
}

export async function docxToMarkdown(arrayBuffer) {
  const zipBytes = new Uint8Array(arrayBuffer);
  const dv = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const xmlBytes = await readZipEntry(zipBytes, dv, 'word/document.xml');
  const xml = new TextDecoder('utf-8').decode(xmlBytes);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Word 文档解析失败');
  const ps = [...doc.getElementsByTagNameNS('*', 'p')];
  const lines = [];
  let started = false;
  for (const p of ps) {
    const line = paragraphLine(p);
    if (!line.trim()) {
      if (started && lines.length && lines[lines.length - 1] !== '') lines.push('');
      continue;
    }
    started = true;
    lines.push(line);
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}
