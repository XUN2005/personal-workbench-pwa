import { modal, toast } from '../lib/ui.js';

/* 弹出输入 PIN 的对话框：resolve(PIN) 或 resolve('')（取消） */
export function askPin(title, okText = '保存') {
  return new Promise(resolve => {
    let done = false;
    const m = modal({
      title, okText, cancelText: '取消',
      body: `<label class="field"><span>PIN（4~12 位数字）</span><input type="password" inputmode="numeric" maxlength="12" data-f="pin" autocomplete="off"></label>
        <label class="field"><span>再输一次</span><input type="password" inputmode="numeric" maxlength="12" data-f="pin2" autocomplete="off"></label>
        <div class="hint">PIN 只在本机用哈希保存。忘记 PIN 可以在设置里清除后重设，不影响密码库主密码。</div>`,
      onOk(body) {
        const a = body.querySelector('[data-f=pin]').value;
        const b = body.querySelector('[data-f=pin2]').value;
        if (!/^\d{4,12}$/.test(a)) { toast('PIN 需要 4~12 位数字', 'warn'); return false; }
        if (a !== b) { toast('两次输入不一致', 'warn'); return false; }
        done = true;
        resolve(a);
        return true;
      },
      done() { if (!done) { done = true; resolve(''); } }
    });
    m.el.addEventListener('click', e => {
      if (done) return;
      if (e.target === m.el || e.target.closest('[data-a="x"],[data-a="no"]')) { done = true; resolve(''); }
    });
  });
}
