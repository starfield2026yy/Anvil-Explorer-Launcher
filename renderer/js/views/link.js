// 联机页：陶瓦联机（Terracotta）—— 通过其本机 HTTP API 创建 / 加入房间
import { state } from '../app.js';
import { capsule, icon, panel, toast, el } from '../ui.js';

const W = window.ael;

const EXCEPTION = {
  0: '连不上房主，房间可能已经关闭',
  1: '和房主的连接断了',
  2: '加入方组网内核崩溃了',
  3: '房主的组网内核崩溃了',
  4: '房主退出了存档，房间已关闭',
  5: '联机协议出错，可以换用官方客户端再试',
};

const DIFFICULTY = { EASIEST: '很容易连上', SIMPLE: '应该能连上', MEDIUM: '可能需要多试几次', TOUGH: '两边网络比较难打洞', UNKNOWN: '正在评估' };

export function renderLink(data, ctx) {
  const page = document.createElement('div');
  page.className = 'page';
  page.style.cssText = 'flex-direction:column;align-items:stretch;gap:10px';

  const stage = document.createElement('div');
  stage.style.cssText = 'flex:1;display:flex;align-items:center;justify-content:center;gap:16px;min-height:0';

  const footer = el(`<div class="panel caps-bar" style="display:flex;align-items:center;gap:10px;justify-content:center;font-size:11px;color:rgba(24,25,29,.62);background:rgba(255,255,255,.72);padding:8px 14px;text-align:center;flex:0 0 auto;margin:0 auto;max-width:760px;width:100%"></div>`);
  const footText = document.createElement('span');
  footText.textContent = '联机由 Terracotta | 陶瓦联机（作者 Burning_TNT，AGPL-3.0）提供，内核以独立进程运行，本启动器只调用其本机 HTTP API。';
  footer.appendChild(footText);

  let view = { kind: 'idle', data: null };
  let timer = null;
  let polling = false;

  const playerName = () => {
    const acc = state.accounts.find((a) => a.id === state.config.selectedAccount);
    return acc ? acc.name : 'AEL Player';
  };

  function stopPolling() {
    clearInterval(timer);
    timer = null;
  }

  ctx.cleanup(() => stopPolling());

  function setState(kind, s) {
    view = { kind, data: s };
    render();
  }

  async function pollOnce() {
    if (polling) return;
    polling = true;
    try {
      const s = await W.linkState();
      if (!s) return;
      const kind = s.state === 'exception' ? 'exception' : s.state === 'host-ok' ? 'host-ok' : s.state === 'guest-ok' ? 'guest-ok' : s.state;
      if (view.kind === 'idle' && kind === 'waiting') return;
      if (kind === 'exception') stopPolling();
      setState(kind, s);
    } catch (e) {
      stopPolling();
      setState('error', { message: e.message });
    } finally {
      polling = false;
    }
  }

  function startPolling() {
    stopPolling();
    timer = setInterval(pollOnce, 800);
    pollOnce();
  }

  async function ensureCore() {
    if (view.kind === 'loading') return;
    setState('loading', null);
    try {
      const res = await W.linkPrepare();
      if (res && res.meta) toast('联机内核就绪 ' + res.meta.version);
      setState('idle', null);
    } catch (e) {
      setState('error', { message: e.message });
    }
  }

  function idleCards() {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;gap:16px;width:100%;max-width:760px';

    const mk = (title, desc, iconName, btnLabel, onClick, primary) => {
      const p = panel();
      p.style.cssText = 'flex:1;padding:26px 24px;text-align:center;display:flex;flex-direction:column;align-items:center';
      p.innerHTML = `<div class="loader-badge" style="width:54px;height:54px;border-radius:16px">${icon(iconName)}</div>
        <div style="font-size:17px;font-weight:650;margin-top:12px">${title}</div>
        <div class="sub" style="margin-top:8px;line-height:1.7;max-width:300px">${desc}</div>`;
      const b = capsule({ label: btnLabel, cls: primary ? 'lg selected' : 'lg', onClick });
      b.style.marginTop = '18px';
      p.appendChild(b);
      return p;
    };

    wrap.append(
      mk('我想当房主', '先在游戏里开一个存档，Esc →「对局域网开放」，再点这里生成邀请码', 'link',
        '创建房间', async () => {
          setState('loading', null);
          try {
            await W.linkHost({ player: playerName() });
            startPolling();
          } catch (e) { setState('error', { message: e.message }); }
        }, true),
      mk('我想当房客', '把房主发来的邀请码粘进来，连上后会出现在多人游戏列表里', 'user',
        '加入房间', async () => {
          const room = await askRoom();
          if (!room) return;
          setState('loading', null);
          try {
            await W.linkJoin({ player: playerName(), room });
            startPolling();
          } catch (e) { setState('error', { message: e.message }); }
        }, false),
    );
    return wrap;
  }

  function askRoom() {
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root');
      const wrap = el(`<div class="modal" style="width:min(420px,90%)">
        <h3>输入联机码</h3>
        <p>房主发来的邀请码，形如 U/ABCD-EFGH-IJKL-MNOP。</p>
        <div class="input-row"><input class="m-input" placeholder="U/XXXX-XXXX-XXXX-XXXX" maxlength="30"/></div>
        <div class="modal-actions"></div>
      </div>`);
      const mask = el('<div class="modal-mask"></div>');
      const close = (v) => { root.classList.remove('on'); root.innerHTML = ''; resolve(v); };
      wrap.querySelector('.modal-actions').append(
        capsule({ label: '取消', cls: 'sm', onClick: () => close(null) }),
        capsule({ label: '加入', cls: 'sm selected', onClick: () => close(wrap.querySelector('.m-input').value.trim() || null) }),
      );
      mask.addEventListener('click', () => close(null));
      root.innerHTML = '';
      root.appendChild(mask);
      root.appendChild(wrap);
      root.classList.add('on');
      setTimeout(() => wrap.querySelector('.m-input').focus(), 60);
    });
  }

  function card(html) {
    const p = panel();
    p.style.cssText = 'padding:26px 30px;width:min(620px,100%);display:flex;flex-direction:column;gap:14px;text-align:center;align-items:center';
    p.innerHTML = html;
    return p;
  }

  function backBar(withReset = true) {
    const row = el(`<div style="display:flex;gap:8px;justify-content:center;margin-top:4px"></div>`);
    row.append(capsule({ label: '返回主页', cls: 'sm', onClick: async () => {
      stopPolling();
      if (withReset) { try { await W.linkReset(); } catch {} }
      setState('idle', null);
    } }));
    return row;
  }

  function copyChip(text) {
    const chip = el(`<div style="display:flex;align-items:center;gap:10px;justify-content:center;flex-wrap:wrap"></div>`);
    const code = el(`<div style="font-family:ui-monospace,monospace;font-size:24px;font-weight:700;letter-spacing:2px;padding:10px 16px;border-radius:12px;background:rgba(255,255,255,.55);border:1px solid rgba(24,25,29,.12)"></div>`);
    code.textContent = text;
    chip.append(code, capsule({ label: '复制', icon: 'copy', cls: 'sm', onClick: async () => {
      try { await navigator.clipboard.writeText(text); toast('已复制'); } catch { toast('复制失败，手动选吧'); }
    } }));
    return chip;
  }

  function members(profiles) {
    const box = el(`<div style="display:flex;flex-direction:column;gap:6px;width:100%;max-width:420px"></div>`);
    (profiles || []).forEach((p) => {
      const kindText = p.kind === 'HOST' ? '房主' : p.kind === 'LOCAL' ? '本机' : '房客';
      box.appendChild(el(`<div style="display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:10px;background:rgba(255,255,255,.62);font-size:12.5px">
        <span style="font-weight:600">${p.name}</span><span style="color:rgba(24,25,29,.55);font-size:11px">${kindText}</span></div>`));
    });
    return box;
  }

  function render() {
    stage.innerHTML = '';
    const k = view.kind;
    const s = view.data || {};

    if (k === 'loading') {
      stage.appendChild(card(`<div class="spinner"></div><div style="font-size:13px;margin-top:10px">正在准备联机内核，第一次会下载约 10MB…</div>`));
    } else if (k === 'error') {
      const c = card(`<div style="font-size:15px;font-weight:650">联机没起来</div>
        <div class="sub" style="margin-top:8px;line-height:1.7;max-width:440px">${s.message || ''}</div>`);
      c.append(capsule({ label: '重试', cls: 'sm selected', onClick: ensureCore }));
      c.append(capsule({ label: '手动导入内核', icon: 'download', cls: 'sm', onClick: async () => {
        try {
          const res = await W.linkImportKernel();
          if (!res) return;
          toast('内核已导入，点重试即可');
          ensureCore();
        } catch (e) { toast('导入失败：' + (e.message || e)); }
      } }));
      stage.appendChild(c);
    } else if (k === 'idle' || k === 'waiting') {
      stage.appendChild(idleCards());
    } else if (k === 'host-scanning') {
      stage.appendChild(card(`<div class="spinner"></div>
        <div style="font-size:15px;font-weight:650">正在等你的存档开放局域网</div>
        <div class="sub" style="margin-top:8px;line-height:1.7;max-width:430px">进入要联机的存档 → 按 Esc →「对局域网开放」→ 创建局域网世界。开好之后这里会自动跳到房间就绪。</div>`));
    } else if (k === 'host-starting') {
      stage.appendChild(card(`<div class="spinner"></div><div style="font-size:14px;margin-top:10px">正在创建房间…</div>
        ${s.room ? `<div style="font-size:12px;color:rgba(24,25,29,.6);margin-top:6px">${s.room}</div>` : ''}`));
    } else if (k === 'host-ok') {
      const c = card(`<div style="font-size:13px;color:rgba(24,25,29,.6)">把下面的邀请码发给朋友，同一版本才能进</div>`);
      c.append(copyChip(s.room || '—'));
      c.append(el(`<div style="font-size:11.5px;color:rgba(24,25,29,.55)">房间已就绪，别关游戏，也别关启动器</div>`));
      c.append(members(s.profiles));
      c.append(backBar());
      stage.appendChild(c);
    } else if (k === 'guest-connecting' || k === 'guest-starting') {
      stage.appendChild(card(`<div class="spinner"></div>
        <div style="font-size:15px;font-weight:650">正在连接房主</div>
        <div class="sub" style="margin-top:8px">${s.difficulty ? DIFFICULTY[s.difficulty] || '' : ''}</div>
        ${s.room ? `<div style="font-size:12px;color:rgba(24,25,29,.6);margin-top:6px">${s.room}</div>` : ''}`));
    } else if (k === 'guest-ok') {
      const c = card(`<div style="font-size:15px;font-weight:650">已经连上房主的世界</div>
        <div class="sub" style="margin-top:8px;line-height:1.7;max-width:430px">回游戏主菜单 → 多人游戏 → 刷新列表就能看到房间；没有的话用下面的地址直连。</div>`);
      if (s.url) c.append(copyChip(s.url));
      c.append(members(s.profiles));
      c.append(backBar());
      stage.appendChild(c);
    } else if (k === 'exception') {
      const c = card(`<div style="font-size:15px;font-weight:650">联机中断</div>
        <div class="sub" style="margin-top:8px;line-height:1.7;max-width:440px">${EXCEPTION[s.type] || '未知错误'}</div>`);
      c.append(capsule({ label: '返回主页', cls: 'sm selected', onClick: async () => {
        stopPolling();
        try { await W.linkReset(); } catch {}
        setState('idle', null);
      } }));
      stage.appendChild(c);
    }
  }

  page.append(stage, footer);
  render();
  ensureCore();

  return page;
}
