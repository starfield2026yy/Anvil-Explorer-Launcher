// 联机页：陶瓦联机（Terracotta）—— 通过其本机 HTTP API 创建 / 加入房间
import { state } from '../app.js';
import { capsule, icon, panel, toast, el, pickList } from '../ui.js';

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

  // 联机内核版本。v0.4.2 的更新说明里明确「移除对 TerracottaLegacy 和 PCL2CE 房间格式的支持」，
  // 所以它跟还在用旧格式的启动器（FCL 之类）看不到同一个房间；0.4.1 两种都认。
  let kernel = '0.4.1';
  let etVersion = '';
  let kernels = { '0.4.1': { note: '兼容 FCL / PCL2CE 等旧房间格式，默认' }, '0.4.2': { note: '最新内核，已移除旧房间格式支持' } };

  const kernelChip = capsule({ label: '内核 0.4.1', cls: 'sm', onClick: async () => {
    const list = Object.entries(kernels).map(([v, info]) => ({ value: v, label: `Terracotta ${v}`, desc: info.note || '' }));
    const picked = await pickList('联机内核版本', list, kernel);
    if (!picked || picked === kernel) return;
    try {
      await W.linkKernel(picked);
      kernel = picked;
      stopPolling();
      view = { kind: 'idle', data: null };
      syncKernelChip();
      toast(picked === '0.4.1' ? '已切到 0.4.1：兼容 FCL 等旧房间格式' : '已切到 0.4.2：只能和同样用 0.4.2 的人连');
      render();
    } catch (e) { toast('切换失败：' + (e.message || e)); }
  } });

  kernelChip.style.cssText = 'flex:0 0 auto;white-space:nowrap';

  function syncKernelChip() {
    const label = `内核 ${kernel}${etVersion ? ' · EasyTier ' + etVersion.replace(/^v/, '') : ''}`;
    kernelChip.querySelector('span') ? (kernelChip.querySelector('span').textContent = label) : (kernelChip.textContent = label);
    kernelChip.title = kernel === '0.4.1'
      ? 'Terracotta 0.4.1：兼容 FCL / PCL2CE 的旧房间格式'
      : 'Terracotta 0.4.2：已移除旧房间格式，只能与 0.4.2 互连';
  }

  // 自检：把「启动器 / 内核 / 系统」三层问题分开，结论直接写出来，不用开 cmd
  const diagChip = capsule({ label: '自检', icon: 'search', cls: 'sm', onClick: async () => {
    openDiag();
  } });

  async function openDiag() {
    const root = document.getElementById('modal-root');
    const mask = el('<div class="modal-mask"></div>');
    const box = el(`<div class="modal" style="width:min(640px,94%);max-height:86vh;display:flex;flex-direction:column">
      <h3>联机自检</h3>
      <div class="sub" style="margin:-4px 0 8px">内核 / 组网方式 / 公共节点 / 内核日志，四项一起看</div>
      <div class="diag-body" style="overflow:auto;flex:0 1 auto;min-height:80px;display:flex;flex-direction:column;gap:8px;font-size:12.5px">
        <div class="sub">正在检查，大约 8 秒…</div>
      </div>
      <div class="modal-actions"></div>
    </div>`);
    const close = () => { root.classList.remove('on'); root.innerHTML = ''; };
    mask.addEventListener('click', close);
    box.querySelector('.modal-actions').appendChild(capsule({ label: '关闭', cls: 'sm', onClick: close }));
    box.querySelector('.modal-actions').appendChild(capsule({ label: '复制结论', cls: 'sm selected', onClick: async () => {
      const txt = box._report;
      if (!txt) return;
      try { await navigator.clipboard.writeText(txt); toast('已复制'); } catch { toast('复制失败，手动选吧'); }
    } }));
    root.innerHTML = '';
    root.appendChild(mask);
    root.appendChild(box);
    root.classList.add('on');

    const body = box.querySelector('.diag-body');
    let r;
    try { r = await W.linkDiag(); } catch (e) { body.innerHTML = `<div>自检失败：${e.message || e}</div>`; return; }

    const line = (ok, text) => `<div style="display:flex;gap:8px;align-items:flex-start;line-height:1.7">
      <span style="flex:0 0 auto;font-weight:700;color:${ok === null ? 'rgba(24,25,29,.6)' : ok ? '#1f7a4d' : '#b23b2e'}">${ok === null ? '·' : ok ? '✓' : '×'}</span>
      <span style="flex:1;min-width:0">${text}</span></div>`;

    const nodes = (r.nodes || []).map((n) => `${n.host}:${n.port} ${n.ok ? `通（${n.ms} ms）` : `不通（${n.note || '失败'}）`}`).join('<br>');
    const alive = (r.nodes || []).filter((n) => n.ok).length;

    body.innerHTML = [
      `<div style="font-weight:650">内核</div>`,
      line(!!r.kernel, `${r.kernel || '未知'}${r.meta && r.meta.easytier_version ? ' · EasyTier ' + r.meta.easytier_version : ''}${r.port === 0 ? '（进程没起来）' : ''}`),
      `<div style="font-weight:650;margin-top:4px">组网方式</div>`,
      line(r.adapter && r.adapter.ok, (r.adapter && r.adapter.detail) || '未知'),
      `<div style="font-weight:650;margin-top:4px">公共节点（${alive}/${(r.nodes || []).length} 可用）</div>`,
      line(alive > 0, nodes || '无'),
      `<div style="font-weight:650;margin-top:4px">结论</div>`,
      (r.verdict || []).map((v) => line(r.verdictOk === false ? false : r.verdictOk === true ? true : null, v)).join(''),
      r.logTail ? `<div style="font-weight:650;margin-top:6px">内核日志（尾部）</div><pre style="flex:0 0 auto;align-self:flex-start;width:100%;box-sizing:border-box;white-space:pre-wrap;word-break:break-all;font-size:11px;line-height:1.5;background:rgba(255,255,255,.6);border:1px solid rgba(24,25,29,.1);border-radius:10px;padding:10px;margin:0;max-height:220px;overflow:auto">${(r.logTail || '').replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</pre>` : `<div class="sub" style="margin-top:6px">没找到内核日志文件（${r.logFile || '路径未命中'}），说明内核这次没写盘</div>`,
    ].join('');

    box._report = [
      `AEL 联机自检 ${new Date(r.at).toLocaleString()}`,
      `内核: ${r.kernel} / EasyTier ${r.meta ? r.meta.easytier_version : '?'}`,
      `组网方式: ${r.adapter ? r.adapter.detail : '?'}`,
      `节点: ${(r.nodes || []).map((n) => `${n.host}:${n.port}=${n.ok ? 'ok' : n.note}`).join(', ')}`,
      `结论: ${(r.verdict || []).join(' / ')}`,
      r.logFile ? `日志: ${r.logFile}` : '日志: 无',
      '',
      r.logTail || '',
    ].join('\n');
  }

  const footer = el(`<div class="panel caps-bar" style="display:flex;align-items:center;gap:10px;justify-content:center;font-size:11px;color:rgba(24,25,29,.62);background:rgba(255,255,255,.72);padding:8px 14px;text-align:center;flex:0 0 auto;flex-wrap:wrap;margin:0 auto;max-width:820px;width:100%"></div>`);
  const footText = document.createElement('span');
  footText.textContent = '联机由 Terracotta | 陶瓦联机（作者 Burning_TNT，AGPL-3.0）提供，内核以独立进程运行，本启动器只调用其本机 HTTP API。';
  footer.appendChild(kernelChip);
  footer.appendChild(diagChip);
  footer.appendChild(footText);
  syncKernelChip();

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
      if (res && res.kernels) kernels = res.kernels;
      if (res && res.kernel) { kernel = res.kernel; }
      if (res && res.meta && res.meta.easytier_version) etVersion = res.meta.easytier_version;
      syncKernelChip();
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
    if (kernel === '0.4.2') {
      wrap.appendChild(el(`<div style="width:100%;max-width:760px;margin-top:-4px;font-size:11.5px;color:rgba(24,25,29,.6);text-align:center;line-height:1.7">
        当前内核 0.4.2 已移除旧房间格式（官方更新说明：「移除对 TerracottaLegacy 和 PCL2CE 房间格式的支持」）：
        FCL 内置的内核还是 0.4.1 一代（EasyTier v2.5.0-terracotta.2），所以和它看不到同一个房间。
        把底部内核切到 <b>0.4.1</b> 再试。</div>`));
    }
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
    } else {
      // 兜底：内核回了没见过的状态，别给用户一张空白页
      stage.appendChild(idleCards());
    }
  }

  page.append(stage, footer);
  render();
  ensureCore();

  return page;
}
