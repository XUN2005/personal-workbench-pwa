/* 笔记导出：把 Markdown 风格内容转成 HTML，用于 Word(.doc) 与 PDF 打印 */
export function escHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function inline(s) {
  let t = escHtml(s);
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  return t;
}

export function mdToHtml(md) {
  const lines = String(md == null ? '' : md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const t = line.trim();
    if (!t) { flush(); continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) { flush(); const lv = h[1].length; out.push('<h' + lv + '>' + inline(h[2]) + '</h' + lv + '>'); continue; }
    const task = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(t);
    if (task) { flush(); const done = task[1].toLowerCase() === 'x'; out.push('<div class="task">' + (done ? '☑' : '☐') + ' ' + inline(task[2]) + '</div>'); continue; }
    const li = /^[-*+]\s+(.*)$/.exec(t);
    if (li) { flush(); out.push('<div class="li">• ' + inline(li[1]) + '</div>'); continue; }
    if (/^\d+[.、]\s+/.test(t)) { flush(); out.push('<div class="li">' + inline(t) + '</div>'); continue; }
    if (/^>\s?/.test(t)) { flush(); out.push('<blockquote>' + inline(t.replace(/^>\s?/, '')) + '</blockquote>'); continue; }
    if (/^(-{3,}|\*{3,})$/.test(t)) { flush(); out.push('<hr>'); continue; }
    if (/^```/.test(t)) { flush(); continue; }
    para.push(t);
  }
  flush();
  return out.join('\n');
}

const BASE_CSS = 'body{font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",SimSun,serif;font-size:12pt;line-height:1.75;color:#222;}h1{font-size:20pt;margin:0 0 14pt;}h2{font-size:16pt;margin:14pt 0 8pt;}h3{font-size:14pt;margin:12pt 0 6pt;}h4{font-size:12.5pt;}p{margin:0 0 8pt;}.task{margin:2pt 0;}.li{margin:2pt 0 2pt 12pt;}blockquote{margin:6pt 12pt;color:#555;border-left:3px solid #ccc;padding-left:8pt;}code{font-family:Consolas,monospace;background:#f2f2f2;padding:0 2pt;}hr{border:0;border-top:1px solid #ddd;margin:10pt 0;}';

export function noteToWordHtml(title, md) {
  return '\ufeff' + '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>' + escHtml(title) + '</title><style>' + BASE_CSS + ' @page{margin:2cm;}</style></head><body><h1>' + escHtml(title) + '</h1>' + mdToHtml(md) + '</body></html>';
}

export function noteToPrintHtml(title, md) {
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escHtml(title) + '</title><style>' + BASE_CSS + ' @page{size:A4;margin:16mm;} body{margin:0;padding:0;}</style></head><body><h1>' + escHtml(title) + '</h1>' + mdToHtml(md) + '</body></html>';
}
