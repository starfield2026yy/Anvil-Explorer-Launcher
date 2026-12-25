// 通用 UI 组件
import { t as tr } from './i18n.js';
export const icon = (name, extra = '') =>
  `<svg class="icon ${extra}" viewBox="0 0 24 24"><use href="#i-${name}"/></svg>`;

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/** 胶囊按钮 */
export function capsule({ label = '', icon: ic = null, cls = '', selected = false, onClick, title = '' }) {
  const node = el(`<button class="capsule ${cls} ${selected ? 'selected' : ''}" title="${title}">
    ${ic ? icon(ic) : ''}${label ? `<span>${label}</span>` : ''}
  </button>`);
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

/** 只放图标的胶囊 */
export function iconButton(name, onClick, title = '', cls = 'icon-only') {
  const node = el(`<button class="capsule ${cls}" title="${title}">${icon(name)}</button>`);
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

let toastTimer = null;
export function toast(text, ms = 2200) {
  text = tr(text);
  const box = document.getElementById('toast');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), ms);
}

/**
 * 弹窗
 * @returns {Promise<any>} 点击按钮的 value，取消为 null
 */
export function modal({ title, text = '', input = null, cls = '', buttons = [{ label: '取消', value: null, cls: 'sm' }, { label: '确定', value: true, cls: 'sm selected' }] }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.classList.add('on');

    const href = root.querySelector('.modal-mask');
    const wrap = el(`<div class="modal${cls ? ' ' + cls : ''}">
      <h3>${title}</h3>
      ${text ? `<p>${text.replace(/\n/g, '<br/>')}</p>` : ''}
      ${input ? `<div class="input-row"><input class="m-input" placeholder="${input.placeholder || ''}" value="${input.value || ''}" maxlength="${input.maxlength || 32}"/></div>` : ''}
      <div class="modal-actions"></div>
    </div>`);

    const actions = wrap.querySelector('.modal-actions');
    const close = (v) => {
      root.classList.remove('on');
      root.innerHTML = '';
      resolve(v);
    };
    for (const b of buttons) {
      const btn = capsule({ label: b.label, cls: b.cls || 'sm', onClick: () => {
        if (b.value === '__input__') return close(wrap.querySelector('.m-input').value.trim());
        close(b.value);
      } });
      actions.appendChild(btn);
    }

    root.innerHTML = '';
    const mask = el('<div class="modal-mask"></div>');
    mask.addEventListener('click', () => close(null));
    root.appendChild(mask);
    root.appendChild(wrap);

    if (input) {
      const inp = wrap.querySelector('.m-input');
      setTimeout(() => inp && inp.focus(), 60);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const ok = buttons.find((b) => b.value === '__input__' || b.value === true);
          close(ok?.value === '__input__' ? inp.value.trim() : ok?.value ?? null);
        }
      });
    }
  });
}

/**
 * 报错卡片：错误信息经常一长串（多个下载源各自的状态码），
 * toast 会截断，得有一块能滚动、能选中复制的区域。
 */
export function errorModal(title, message) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.classList.add('on');
    const wrap = el(`<div class="modal err-modal">
      <h3>${title}</h3>
      <p>详细信息在下面，可以选中复制发给开发者。</p>
      <pre class="err-detail"></pre>
      <div class="modal-actions"></div>
    </div>`);
    wrap.querySelector('.err-detail').textContent = String(message || '未知错误');
    const close = () => { root.classList.remove('on'); root.innerHTML = ''; resolve(); };
    const mask = el('<div class="modal-mask"></div>');
    mask.addEventListener('click', close);
    wrap.querySelector('.modal-actions').appendChild(capsule({ label: '知道了', cls: 'sm selected', onClick: close }));
    root.innerHTML = '';
    root.append(mask, wrap);
  });
}

/** 二次确认的危险操作 */
export async function confirmDanger(title, text, okLabel = '确认删除') {
  const first = await modal({
    title,
    text,
    buttons: [
      { label: '取消', value: false, cls: 'sm' },
      { label: '继续', value: true, cls: 'sm selected' },
    ],
  });
  if (!first) return false;
  return !!(await modal({
    title: '再次确认',
    text: '此操作不可恢复，确定继续吗？',
    buttons: [
      { label: '取消', value: false, cls: 'sm' },
      { label: okLabel, value: true, cls: 'sm selected' },
    ],
  }));
}

export function emptyState(text) {
  return el(`<div class="empty"><div><div style="font-size:13px">${text}</div></div></div>`);
}

export function loadingState(text = '加载中…') {
  return el(`<div class="empty"><div style="display:flex;align-items:center;gap:10px;justify-content:center">
    <div class="spinner"></div><span>${text}</span></div></div>`);
}

export function panel(cls = '') {
  return el(`<section class="panel ${cls}"></section>`);
}

/** 单选列表弹层：list = [{label, desc, value}]，返回 value 或 null */
export function pickList(title, list, current = '', extra = null, opts = {}) {
  // confirm: 点一项先只是选中，还要按「确定」才生效。
  // 下载源、筛选版本这类单选以前只有「取消」，选了立刻关窗，像是没点完
  const needConfirm = !!opts.confirm;
  let pending = current;
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.classList.add('on');
    const wrap = el(`<div class="modal"><h3>${title}</h3><div class="pick-list"></div><div class="modal-actions"></div></div>`);
    const box = wrap.querySelector('.pick-list');
    const close = (v) => { root.classList.remove('on'); root.innerHTML = ''; resolve(v); };

    const all = (extra ? [extra, ...list] : list.slice());
    let filter = '';
    let searchBox = null;
    if (list.length > 10) {
      searchBox = el('<div class="input-row" style="margin:0 0 8px"><input class="m-input" placeholder="筛选…" style="width:100%"/></div>');
      const inp = searchBox.querySelector('input');
      inp.addEventListener('input', () => { filter = inp.value.trim().toLowerCase(); paint(); });
      wrap.querySelector('h3').after(searchBox);
      setTimeout(() => inp.focus(), 60);
    }

    function paint() {
      box.innerHTML = '';
      const rows = filter
        ? all.filter((it) => (it.label + ' ' + (it.desc || '')).toLowerCase().includes(filter))
        : all.slice();
      if (!rows.length) box.appendChild(el('<div class="pick-empty">没有匹配的</div>'));
      const chosen = needConfirm ? pending : current;
      rows.forEach((it) => {
        const row = el(`<div class="pick-row ${it.value === chosen ? 'on' : ''}"><span class="pick-dot"></span><div class="pick-txt"><b>${it.label}</b><small>${it.desc || ''}</small></div></div>`);
        row.addEventListener('click', () => {
          if (!needConfirm) { close(it.value); return; }
          pending = it.value;
          paint();
        });
        box.appendChild(row);
      });
    }
    paint();

    const cancel = capsule({ label: '取消', cls: 'sm', onClick: () => close(null) });
    wrap.querySelector('.modal-actions').appendChild(cancel);
    if (needConfirm) {
      wrap.querySelector('.modal-actions').appendChild(
        capsule({ label: '确定', cls: 'sm selected', onClick: () => close(pending) }),
      );
    }

    root.innerHTML = '';
    const mask = el('<div class="modal-mask"></div>');
    mask.addEventListener('click', () => close(null));
    root.appendChild(mask);
    root.appendChild(wrap);
  });
}

/**
 * 缺 Java 时的统一提示：确认就当场装一份（跟着版本/启动一起走），拒绝就先继续。
 * 返回 true 表示 Java 已经就绪（或本来就有），false 表示玩家选择先不装。
 */
/** Java 运行时选择面板：内置版本 / 本机 / 已导入 / 自动，选一个点确定 */
export async function javaPicker(opts = {}) {
  const W = window.ael;
  const { mode = 'use', needMajor = 17, instanceId = '', current = '' } = opts;
  if (!W.javaList) return null;

  let data;
  try { data = await W.javaList(); } catch (e) { toast('读不到 Java 列表：' + (e.message || e)); return null; }

  const root = document.getElementById('modal-root');
  root.classList.add('on');

  const rows = [];
  if (mode === 'use') {
    rows.push({ key: 'auto', name: '自动选择', sub: '按版本要求挑合适的 Java，缺哪个就补哪个', badge: '' });
  }
  for (const b of data.bundled) {
    rows.push({
      key: `b${b.major}`,
      name: `Java ${b.major}`,
      sub: b.ready ? '已解压到启动器目录，直接用' : (b.archive ? '随启动器内置，解压即用，不用联网' : '尚未安装'),
      badge: '内置',
      major: b.major,
      path: b.path,
      ready: b.ready,
    });
  }
  for (const j of data.system) {
    // 同大版本已经有内置/已解压的了，就不再重复列本机的
    if (data.bundled.some((b) => b.major === j.major || (b.path && b.path === j.path))) continue;
    rows.push({
      key: `s${j.path}`,
      name: `Java ${j.major}`,
      // 只写“本机”时，几行长得一模一样；把真实路径带上，谁是谁一眼分得清
      sub: `${j.version}${j.vendor ? ' · ' + j.vendor : ''} · ${j.path}`,
      badge: '本机', major: j.major, path: j.path, ready: true,
    });
  }
  for (const j of data.imported) {
    rows.push({ key: `i${j.path}`, name: `Java ${j.major}`, sub: j.path, badge: '已导入', major: j.major, path: j.path, ready: true });
  }

  let picked = '';
  const cur = current || data.selected || '';
  if (mode === 'install') {
    const need = Number(needMajor);
    const fit = rows.find((r) => r.major === need && r.badge === '内置')
      || rows.find((r) => r.major === need)
      // 16 及以上高一点没关系：需要 16 时内置 17 就该直接选中
      || (need >= 16 ? rows.filter((r) => r.major >= need).sort((a, b) => a.major - b.major)[0] : null);
    picked = fit ? fit.key : '';
  } else if (cur) {
    const fit = rows.find((r) => r.path === cur);
    picked = fit ? fit.key : '';
  } else {
    picked = 'auto';
  }

  const wrap = el(`<div class="modal java-pick">
    <h3>${mode === 'install' ? `需要 Java ${needMajor}${Number(needMajor) >= 16 ? ' 或更高' : ''}` : '切换 Java 运行时'}</h3>
    <p>${mode === 'install'
      ? '选一个下面的 Java，点确定就开始装。内置的几个随启动器带着，解压一下就能用，不用等下载。'
      : '选哪个就用哪个启动；「自动选择」会按版本所需的大版本自己挑。也可以把本机的 Java 导进来。'}</p>
    <div class="jp-list"></div>
    <div class="modal-actions"></div>
  </div>`);

  const list = wrap.querySelector('.jp-list');
  function paint() {
    list.innerHTML = '';
    for (const r of rows) {
      const item = el(`<div class="jp-item ${picked === r.key ? 'on' : ''}">
        <span class="jp-dot"></span>
        <div class="jp-main">
          <div class="jp-name">${r.name}${r.badge ? `<em class="jp-badge ${r.badge === '内置' ? '' : 'b2'}">${r.badge}</em>` : ''}${r.ready === false ? '<em class="jp-badge b2">待安装</em>' : ''}</div>
          <div class="jp-sub">${r.sub}</div>
        </div>
      </div>`);
      item.addEventListener('click', () => { picked = r.key; paint(); });
      list.appendChild(item);
    }
  }
  paint();

  const actions = wrap.querySelector('.modal-actions');
  const done = (v) => {
    root.classList.remove('on');
    root.innerHTML = '';
    resolve(v);
  };
  const importBtn = capsule({ label: '导入 Java…', icon: 'folder', cls: 'sm', onClick: async () => {
    try {
      const info = await W.importJava();
      if (!info) return;
      rows.push({ key: `i${info.path}`, name: `Java ${info.major}`, sub: info.path, badge: '已导入', major: info.major, path: info.path, ready: true });
      picked = `i${info.path}`;
      paint();
      toast(`已导入 Java ${info.major}`);
    } catch (e) { toast(e.message || '导入失败'); }
  } });
  actions.append(
    capsule({ label: '取消', cls: 'sm', onClick: () => done(null) }),
    importBtn,
    capsule({ label: mode === 'install' ? '确定并安装' : '确定', cls: 'sm selected', onClick: () => go() }),
  );

  root.innerHTML = '';
  const mask = el('<div class="modal-mask"></div>');
  mask.addEventListener('click', () => done(null));
  root.appendChild(mask);
  root.appendChild(wrap);

  let resolve;
  const promise = new Promise((r) => { resolve = r; });

  let busy = false;
  async function go() {
    if (busy) return;
    const row = rows.find((r) => r.key === picked);
    if (!row) { toast('先选一个 Java'); return; }
    let target = row.path || '';
    if (row.key !== 'auto' && !row.ready) {
      busy = true;
      const fl = taskFloat(`安装 Java ${row.major}`);
      toast(`正在解压 Java ${row.major}…`);
      try {
        const res = await W.javaInstall(row.major);
        target = res.path;
        fl.done();
        row.ready = true;
        row.path = target;
        toast(res.text || `Java ${row.major} 已就绪`);
      } catch (e) {
        fl.done();
        toast(`Java ${row.major} 安装失败：` + (e.message || e));
        busy = false;
        return;
      }
      busy = false;
    }
    try {
      if (instanceId) await W.setInstanceJava(instanceId, target);
      else await W.selectJava(target);
    } catch (e) { toast(e.message || '保存失败'); return; }
    done({ path: target, major: row.major || 0, key: row.key });
  }

  return promise;
}

/** 缺 Java 时先问一句，确认后进选择面板挑版本 */
export async function ensureJavaPrompt({ instanceId = '', gameVersion = '' } = {}) {
  const W = window.ael;
  if (!W.javaCheck) return true;
  let st;
  try { st = await W.javaCheck({ instanceId, gameVersion }); } catch { return true; }
  if (!st || st.has) return true;

  const res = await javaPicker({ mode: 'install', needMajor: st.major, instanceId, current: '' });
  if (!res) return false;
  return true;
}

/** 主进程把 abort 翻成了「操作被取消了。」这类人话，各处 catch 里别再各写一套正则 */
export function isCancel(e) {
  const m = (e && (e.message ? e.message : String(e))) || '';
  // 只认「真的被取消」的措辞。别把「正在安装…等它装完再来（浮窗可以取消）」这种
  // 排队提示也算成取消——那会把一条正经的阻塞错误显示成「已取消」。
  if (/正在安装|等它装完|正在导入/.test(m)) return false;
  return /已取消|被取消|操作被取消|abort|cancel/i.test(m);
}

/* ---------- 安装进度浮窗（隐藏后收成右下角进度球） ---------- */
let floatBox = null;
let miniBall = null;

function ensureBall() {
  if (miniBall) return miniBall;
  const ball = document.createElement('div');
  ball.className = 'task-ball';
  ball.style.cssText = [
    'position:fixed', 'right:22px', 'bottom:22px', 'width:58px', 'height:58px',
    'border-radius:50%', 'z-index:60', 'cursor:pointer', 'display:grid', 'place-items:center',
    'box-shadow:0 8px 24px rgba(0,0,0,.18)', 'padding:5px',
    'background:conic-gradient(#18191d 0%, rgba(20,21,24,.16) 0)',
    'transition:transform .16s ease',
  ].join(';');
  const inner = document.createElement('div');
  inner.style.cssText = [
    'width:100%', 'height:100%', 'border-radius:50%', 'background:rgba(255,255,255,.94)',
    'display:grid', 'place-items:center', 'font-size:12px', 'font-weight:650', 'color:#18191d',
    'line-height:1', 'user-select:none',
  ].join(';');
  inner.textContent = '0%';
  ball.appendChild(inner);
  ball.title = '安装进行中，点击查看';
  ball.addEventListener('mouseenter', () => { ball.style.transform = 'scale(1.06)'; });
  ball.addEventListener('mouseleave', () => { ball.style.transform = 'scale(1)'; });
  ball.addEventListener('click', () => {
    if (floatBox) floatBox.style.display = '';
    ball.remove();
    miniBall = null;
  });
  ball._inner = inner;
  document.body.appendChild(ball);
  miniBall = ball;
  return ball;
}

function paintBall(p) {
  if (!miniBall) return;
  const pct = Math.max(0, Math.min(100, Math.round(p * 100)));
  miniBall._inner.textContent = pct + '%';
  miniBall.style.background = `conic-gradient(#18191d ${pct}%, rgba(20,21,24,.16) ${pct}%)`;
}

/**
 * 右下角的进度浮窗。
 * @param {string} title 标题
 * @param {string} taskId 取消用的任务 id（和主进程 taskSignal 的 key 一致）；
 *                        不传就没有取消按钮 —— 不要摆一个按了没反应的假按钮。
 */
export function taskFloat(title, taskId = '') {
  if (floatBox) floatBox.remove();
  if (miniBall) { miniBall.remove(); miniBall = null; }
  floatBox = document.createElement('div');
  floatBox.className = 'task-float';
  floatBox.innerHTML = `
    <h4>${title}</h4>
    <div class="progress"><i style="width:0%"></i></div>
    <div class="tf-sub">准备中…</div>`;
  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;margin-top:12px;justify-content:flex-end';
  const hideBtn = capsule({ label: '隐藏', cls: 'sm', onClick: () => {
    floatBox.style.display = 'none';
    ensureBall();
    const bar = floatBox.querySelector('.progress > i');
    paintBall((parseFloat(bar?.style.width) || 0) / 100);
  } });
  actions.append(hideBtn);
  if (taskId) {
    let asked = false;
    const cancelBtn = capsule({ label: '取消', cls: 'sm', onClick: async () => {
      if (asked) return;
      asked = true;
      cancelBtn.querySelector('span').textContent = '取消中…';
      // 点了就立刻收面板：玩家要的是「按下去这一下就停了」，
      // 而不是盯着浮窗等后端把话回过来。真正的停止在后台继续做。
      writeDone();
      try { await window.ael.cancelTask(taskId); } catch {}
      // 广播一下：谁拿着「同一时刻只能有一个任务」这种锁，都在这儿放掉，
      // 不然取消之后下一次操作会被自己的锁挡在门外（「正在导入，等它装完」）。
      try { window.dispatchEvent(new CustomEvent('ael:task-cancel', { detail: taskId })); } catch {}
    } });
    actions.append(cancelBtn);
  }
  floatBox.appendChild(actions);
  document.body.appendChild(floatBox);
  function writeDone() {
    floatBox?.remove();
    floatBox = null;
    if (miniBall) { miniBall.remove(); miniBall = null; }
  }
  return {
    update(p, text) {
      const bar = floatBox.querySelector('.progress > i');
      const sub = floatBox.querySelector('.tf-sub');
      if (bar) bar.style.width = Math.round(p * 100) + '%';
      if (sub) sub.textContent = `${Math.round(p * 100)}% · ${text || ''}`;
      paintBall(p);
    },
    done() { writeDone(); },
  };
}

// 所有安装任务共用一个进度通道：面板和右下角的球同步刷新
window.ael.onTaskProgress(({ p, text }) => {
  if (floatBox) {
    const bar = floatBox.querySelector('.progress > i');
    const sub = floatBox.querySelector('.tf-sub');
    if (bar) bar.style.width = Math.round(p * 100) + '%';
    if (sub) sub.textContent = `${Math.round(p * 100)}% · ${text || ''}`;
  }
  paintBall(p);
});

/**
 * 壁纸选择：缩略图画廊。
 * 返回 { type:'builtin', id } / { type:'custom', rel } / null（取消）。
 * builtins 来自 /assets/wallpapers/*，custom 是当前那张（没有就不显示）。
 */
export function wallpaperGallery({ builtins = [], current = {}, onPickLocal = null } = {}) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.classList.add('on');
    const wrap = el(`<div class="modal wp-modal">
      <h3>选择壁纸</h3>
      <p>点一张就立刻换。也可以选自己电脑上的图片，会复制进启动器数据目录，原文件删了也不影响。</p>
      <div class="wp-grid"></div>
      <div class="modal-actions"></div>
    </div>`);
    const grid = wrap.querySelector('.wp-grid');
    const close = (v) => { root.classList.remove('on'); root.innerHTML = ''; resolve(v); };

    const tile = (cls, html, onClick) => {
      const d = el(`<button class="wp-tile ${cls}">${html}</button>`);
      d.addEventListener('click', onClick);
      return d;
    };

    for (const w of builtins) {
      const on = current.type !== 'custom' && Number(current.id || 1) === w.id;
      grid.appendChild(tile(on ? 'on' : '', `<img src="${w.url}" alt="壁纸 ${w.id}" draggable="false" /><span class="wp-name">内置 ${w.id}</span>`,
        () => close({ type: 'builtin', id: w.id })));
    }

    if (current.type === 'custom' && current.rel) {
      grid.appendChild(tile('on', `<img src="/media/${current.rel}" alt="自定义壁纸" draggable="false" /><span class="wp-name">当前自定义</span>`,
        () => close({ type: 'custom', rel: current.rel })));
    }

    const pickTile = tile('pick', `<span class="wp-plus">+</span><span class="wp-name">从本地选择</span>`, async () => {
      if (!onPickLocal) return;
      close(null);
      await onPickLocal();
    });
    grid.appendChild(pickTile);

    wrap.querySelector('.modal-actions').appendChild(capsule({ label: '取消', cls: 'sm', onClick: () => close(null) }));
    root.innerHTML = '';
    const mask = el('<div class="modal-mask"></div>');
    mask.addEventListener('click', () => close(null));
    root.appendChild(mask);
    root.appendChild(wrap);
  });
}
