// 导出整合包：把一个实例的模组 / 配置 / 资源包 / 光影 / 存档打成标准整合包
//
// 打出来的是真·标准格式，不是自家方言：
//   .mrpack      → Modrinth App / Prism / FCL 直接导入
//   CurseForge   → manifest.json + overrides，Prism / ATLauncher / CF App 都认
// 包内文件全部放在 overrides 里，不带下载链接，所以离线也能装。
import { state } from './app.js';
import { capsule, el, icon, toast, taskFloat } from './ui.js';

const W = window.ael;

const mb = (n) => (n >= 1073741824
  ? `${(n / 1073741824).toFixed(1)} GB`
  : n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (t) => {
  if (!t) return '';
  const d = new Date(t);
  const now = Date.now();
  const days = (now - t) / 86400000;
  if (days < 1) return '今天玩过';
  if (days < 30) return `${Math.floor(days)} 天前`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};

/** 方形勾选框（模组/资源包这类多选一律方框，跟账号的圆形单选区分开） */
function checkRow({ label, desc = '', checked = false, locked = false, onChange = null }) {
  const row = el(`<div class="exp-row ${checked ? 'on' : ''} ${locked ? 'locked' : ''}">
    <div class="exp-box">${icon('check')}</div>
    <div class="exp-txt"><b>${label}</b>${desc ? `<small>${desc}</small>` : ''}</div>
  </div>`);
  if (locked) return { node: row, get: () => true, set: () => {} };
  let on = checked;
  const paint = () => row.classList.toggle('on', on);
  row.addEventListener('click', () => {
    on = !on;
    paint();
    if (onChange) onChange(on);
  });
  row.classList.toggle('on', on);
  return { node: row, get: () => on, set: (v) => { on = v; paint(); } };
}

/** 导出面板：选包名、包版本、要带哪些东西、哪个格式 */
function exportDialog(info, opts = {}) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.classList.add('on');

    const wrap = el(`<div class="modal exp-modal">
      <h3>导出整合包</h3>
      <p>把「${info.name}」现有的内容打成一个标准整合包，别的启动器也能直接导入。</p>
      <div class="exp-facts"></div>
      <div class="exp-two">
        <div><span>包名</span><input class="m-input exp-name" value="${info.name}" maxlength="48" /></div>
        <div><span>包版本</span><input class="m-input exp-ver" value="1.0.0" maxlength="16" /></div>
      </div>
      <div class="exp-body">
        <div class="exp-rows"></div>
        <div class="exp-worlds" style="display:none"></div>
      </div>
      <div class="exp-fmt"></div>
      <div class="modal-actions"></div>
    </div>`);

    const close = (v) => {
      root.classList.remove('on');
      root.innerHTML = '';
      resolve(v);
    };
    const mask = el('<div class="modal-mask"></div>');
    mask.addEventListener('click', () => close(null));
    root.innerHTML = '';
    root.append(mask, wrap);

    // ---- 顶部信息 ----
    const facts = wrap.querySelector('.exp-facts');
    const ld = info.loader && info.loader !== 'vanilla'
      ? `${info.loader}${info.loaderVersion ? ' ' + info.loaderVersion : ''}`
      : '原版';
    facts.innerHTML = `
      <span class="exp-chip">Minecraft ${info.gameVersion || '未知'}</span>
      <span class="exp-chip">${ld}</span>
      <span class="exp-chip">模组 ${info.mods.count}</span>
      <span class="exp-chip">存档 ${info.worlds.length}</span>`;

    // ---- 勾选项 ----
    const rows = wrap.querySelector('.exp-rows');
    const worldsBox = wrap.querySelector('.exp-worlds');

    const modRow = checkRow({
      label: '模组',
      desc: info.mods.count
        ? `${info.mods.count} 个 · ${mb(info.mods.size)}${info.mods.disabled ? `（另有 ${info.mods.disabled} 个已禁用，不带）` : ''}`
        : '这个实例没有模组',
      checked: info.mods.count > 0,
      locked: true,
    });
    const cfgRow = checkRow({
      label: '配置',
      desc: info.config.count ? `config 下 ${info.config.count} 个文件 · ${mb(info.config.size)}` : '没有配置文件',
      checked: info.config.count > 0,
    });
    const rpRow = checkRow({
      label: '资源包',
      desc: info.resourcepacks.count ? `${info.resourcepacks.count} 个文件 · ${mb(info.resourcepacks.size)}` : '没有资源包',
      checked: false,
    });
    const spRow = checkRow({
      label: '光影',
      desc: info.shaderpacks.count ? `${info.shaderpacks.count} 个文件 · ${mb(info.shaderpacks.size)}` : '没有光影',
      checked: false,
    });
    const worldRow = checkRow({
      label: '存档（世界）',
      desc: info.worlds.length ? `${info.worlds.length} 个世界，默认不带，勾上可以挑具体哪个` : '没有存档',
      checked: !!opts.world,
      onChange: (on) => { worldsBox.style.display = on ? 'block' : 'none'; },
    });
    for (const r of [modRow, cfgRow, rpRow, spRow, worldRow]) rows.appendChild(r.node);
    if (opts.world) worldsBox.style.display = 'block';
    if (!info.mods.count) modRow.node.style.opacity = '.55';

    // ---- 世界列表 ----
    const worldPick = new Map();
    if (info.worlds.length) {
      const head = el(`<div class="exp-whead"><span>选择要打包的世界</span><div class="exp-wall">全选</div></div>`);
      worldsBox.appendChild(head);
      const list = el('<div class="exp-wlist"></div>');
      for (const w of info.worlds) {
        const only = opts.world && w.name === opts.world;
        const r = checkRow({ label: w.name, desc: `${mb(w.size)} · ${when(w.mtime)}`, checked: !opts.world || only });
        worldPick.set(w.name, r);
        list.appendChild(r.node);
      }
      worldsBox.append(list);
      head.querySelector('.exp-wall').addEventListener('click', () => {
        const on = [...worldPick.values()].every((r) => r.get());
        for (const r of worldPick.values()) r.set(!on);
      });
    } else {
      worldRow.node.style.opacity = '.55';
    }

    // ---- 格式 ----
    const fmtBox = wrap.querySelector('.exp-fmt');
    let format = 'mrpack';
    const fmts = [
      { id: 'mrpack', label: '.mrpack', desc: 'Modrinth 标准，推荐' },
      { id: 'curseforge', label: 'CurseForge zip', desc: 'manifest.json 格式' },
    ];
    const fmtBtns = fmts.map((f) => {
      const b = capsule({
        label: f.label, cls: 'sm', selected: f.id === format, title: f.desc,
        onClick: () => { format = f.id; fmtBtns.forEach((x, i) => x.classList.toggle('selected', fmts[i].id === format)); },
      });
      fmtBox.appendChild(b);
      return b;
    });
    fmtBox.appendChild(el(`<div class="exp-hint">包内文件放在 overrides 里、不带下载链接，离线也能装；代价是包大一点</div>`));

    // ---- 按钮 ----
    const actions = wrap.querySelector('.modal-actions');
    actions.append(
      capsule({ label: '取消', cls: 'sm', onClick: () => close(null) }),
      capsule({ label: '导出', cls: 'sm selected', onClick: () => {
        const name = wrap.querySelector('.exp-name').value.trim() || info.name;
        const packVersion = wrap.querySelector('.exp-ver').value.trim() || '1.0.0';
        const include = {
          mods: modRow.get(),
          config: cfgRow.get(),
          resourcepacks: rpRow.get(),
          shaderpacks: spRow.get(),
          worlds: worldRow.get(),
          worldNames: worldRow.get() ? [...worldPick.entries()].filter(([, r]) => r.get()).map(([n]) => n) : [],
        };
        if (!include.mods && !include.config && !include.resourcepacks && !include.shaderpacks && !include.worlds) {
          return toast('至少勾一样要带的东西');
        }
        if (include.worlds && !include.worldNames.length) return toast('至少选一个世界');
        close({ name, packVersion, include, format });
      } }),
    );

    setTimeout(() => wrap.querySelector('.exp-name').focus(), 80);
  });
}

/**
 * 导出流程入口：盘点 → 面板 → 选保存位置 → 打包。
 * @param {string} instanceId 实例 id（省略则用当前选中的）
 */
export async function exportPackFlow(instanceId, opts = {}) {
  const id = instanceId || state.config.selectedInstance;
  if (!id) return toast('先选一个实例');

  let info;
  try { info = await W.inspectExport(id); } catch (e) { return toast(e.message || String(e)); }

  if (!info.gameVersion) {
    await new Promise((r) => {
      const root = document.getElementById('modal-root');
      root.classList.add('on');
      const mask = el('<div class="modal-mask"></div>');
      const wrap = el(`<div class="modal"><h3>导不了</h3><p>这个实例的元数据里没有 Minecraft 版本，导出来的整合包别人装不上。</p><div class="modal-actions"></div></div>`);
      const btn = capsule({ label: '知道了', cls: 'sm selected', onClick: () => { root.classList.remove('on'); root.innerHTML = ''; r(); } });
      wrap.querySelector('.modal-actions').appendChild(btn);
      root.innerHTML = '';
      root.append(mask, wrap);
    });
    return;
  }

  const cfg = await exportDialog(info, opts);
  if (!cfg) return null;

  const task = taskFloat(`导出 ${cfg.name}`);
  try {
    const res = await W.exportPack({ instanceId: id, ...cfg });
    if (!res) { task.done(); return null; }   // 用户在保存对话框里取消
    task.update(1, '导出完成');
    const target = res.format === 'curseforge' ? 'CurseForge zip' : '.mrpack';
    const bits = [res.mods ? `${res.mods} 个模组` : '', res.worlds ? `${res.worlds} 个世界` : ''].filter(Boolean).join(' · ');
    toast(`已导出 ${target}${bits ? '：' + bits : ''} · ${mb(res.bytes)}`);
    return res;
  } catch (e) {
    toast('导出失败：' + (e.message || e));
    return null;
  } finally { task.done(); }
}
