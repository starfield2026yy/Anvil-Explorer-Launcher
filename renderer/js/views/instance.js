// 实例管理：当前版本自己的模组 / 资源包 / 光影 / 世界
import { state, refresh, navigate } from '../app.js';
import { capsule, icon, iconButton, panel, toast, confirmDanger, emptyState, loadingState, pickList } from '../ui.js';
import { exportPackFlow } from '../exportpack.js';

const W = window.ael;

const TABS = [
  { id: 'mod', label: '模组', icon: 'box' },
  { id: 'resourcepack', label: '资源包', icon: 'box' },
  { id: 'shader', label: '光影', icon: 'box' },
  { id: 'saves', label: '世界', icon: 'grass' },
];

function fmtSize(n) {
  if (n > 1024 * 1024) return (n / 1048576).toFixed(1) + ' MB';
  if (n > 1024) return Math.round(n / 1024) + ' KB';
  return n + ' B';
}

export function renderInstance(data, ctx) {
  const id = data || state.config.selectedInstance;
  const inst = state.instances.find((i) => i.id === id);
  if (!inst) {
    const page = document.createElement('div');
    page.className = 'page';
    page.style.cssText = 'align-items:center;justify-content:center';
    page.appendChild(emptyState('先选一个实例'));
    return page;
  }

  const page = document.createElement('div');
  page.className = 'page';
  page.style.cssText = 'flex-direction:column;align-items:stretch;gap:10px';

  let tab = 'mod';

  const topBar = panel('caps-bar');
  topBar.style.cssText = 'padding:8px 12px;display:flex;align-items:center;gap:8px;flex:0 0 auto';

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;gap:10px;margin-right:auto;min-width:0';
  head.innerHTML = `<div style="font-size:13.5px;font-weight:700;white-space:nowrap">${inst.name}</div>
    <div style="font-size:11.5px;color:rgba(24,25,29,.55);white-space:nowrap">${inst.version} · ${inst.loader === 'vanilla' ? '原版' : inst.loader}${inst.loaderVersion ? ' ' + inst.loaderVersion : ''}</div>`;

  const back = iconButton('left', () => navigate('versions'), '返回版本列表', 'capsule sm icon-only');

  const tabsBox = document.createElement('div');
  tabsBox.style.cssText = 'display:flex;gap:6px';

  const importBtn = capsule({ label: '导入文件', icon: 'download', cls: 'sm', onClick: async () => {
    if (tab === 'saves') return toast('世界放进存档目录就行，点右上角打开文件夹');
    try {
      const files = await W.importContent({ kind: tab, instanceId: id });
      if (files.length) { toast(`已导入 ${files.length} 个文件`); fill(); }
    } catch (e) { toast(e.message); }
  } });

  const exportBtn = iconButton('box', () => exportPackFlow(id), '把这个实例导出成整合包', 'capsule sm icon-only');

  const folderBtn = iconButton('folder', () => W.openInstanceFolder(id), '打开实例文件夹', 'capsule sm icon-only');

  // 这个实例用哪个账号启动（空 = 跟随全局）
  const accName = () => {
    if (!inst.accountId) {
      const g = (state.accounts || []).find((a) => a.id === state.config.selectedAccount);
      return '跟随全局：' + (g ? g.name : '未选择');
    }
    const a = (state.accounts || []).find((x) => x.id === inst.accountId);
    return a ? a.name : '账号已删除';
  };
  const accBtn = capsule({ label: accName(), icon: 'user', cls: 'sm', onClick: async () => {
    const list = (state.accounts || []).map((a) => ({ label: a.name, desc: a.type === 'microsoft' ? '微软账户' : '离线账户' , value: a.id }));
    const pick = await pickList('这个实例用哪个账号启动', list, inst.accountId || '', { label: '跟随全局账号', desc: '在「账号」页选的那个账号', value: '' });
    if (pick === null) return;
    try {
      const r = await W.setInstanceAccount({ id, accountId: pick });
      inst.accountId = pick;
      accBtn.querySelector('span').textContent = accName();
      toast(pick ? '已绑定账号' : '已改为跟随全局账号');
    } catch (e) { toast(e.message); }
  } });

  const body = document.createElement('div');
  body.className = 'scroll';
  body.style.cssText = 'display:flex;flex-direction:column;gap:8px;flex:1;min-height:0;padding-right:4px';

  function buildTabs() {
    tabsBox.innerHTML = '';
    for (const t of TABS) {
      tabsBox.appendChild(capsule({
        label: t.label,
        cls: 'sm',
        selected: tab === t.id,
        onClick: () => { tab = t.id; buildTabs(); fill(); },
      }));
    }
    importBtn.style.display = tab === 'saves' ? 'none' : '';
  }

  async function fillContent(kind) {
    body.innerHTML = '';
    body.appendChild(loadingState());
    let files = [];
    try {
      files = await W.listContent({ kind, instanceId: id });
    } catch (e) {
      body.innerHTML = '';
      body.appendChild(emptyState('读取失败：' + e.message));
      return;
    }
    body.innerHTML = '';
    if (!files.length) {
      body.appendChild(emptyState('这个实例还没有装任何东西，去「下载」页搜一个装进来'));
      return;
    }
    for (const f of files) {
      const meta = f.meta || {};
      const card = document.createElement('div');
      card.className = 'card';

      const cover = document.createElement('div');
      card.dataset.file = f.fileName;
      cover.style.cssText = 'width:46px;height:46px;border-radius:11px;overflow:hidden;flex:0 0 auto;display:grid;place-items:center;background:rgba(255,255,255,.6);border:1px solid rgba(24,25,29,.08)';
      if (meta.icon) {
        const img = document.createElement('img');
        img.dataset.role = 'cover';
        img.src = meta.icon;
        img.alt = '';
        img.style.cssText = 'width:100%;height:100%;object-fit:cover';
        cover.appendChild(img);
      } else {
        cover.innerHTML = icon('box');
      }

      const info = document.createElement('div');
      info.style.cssText = 'flex:1;min-width:0';
      const line1 = document.createElement('div');
      line1.className = 'card-title';
      line1.style.cssText = 'display:flex;align-items:baseline;gap:8px;min-width:0';
      const nameEl = document.createElement('span');
      nameEl.dataset.role = 'name';
      nameEl.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      nameEl.textContent = meta.name || f.fileName.replace(/\.(jar|zip)(\.disabled)?$/i, '');
      const verEl = document.createElement('span');
      verEl.style.cssText = 'font-size:11px;font-weight:500;color:rgba(24,25,29,.5);white-space:nowrap';
      verEl.textContent = [meta.version, meta.loader].filter(Boolean).join(' · ');
      line1.append(nameEl, verEl);

      const line2 = document.createElement('div');
      line2.className = 'meta-line';
      line2.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      const bits = [fmtSize(f.size)];
      if (meta.description) bits.push(meta.description.replace(/\s+/g, " ").replace(/，?已禁用/g, "").slice(0, 70));
      if (!f.enabled) bits.push('已禁用');
      line2.textContent = bits.join(' · ');

      info.append(line1, line2);
      card.append(cover, info);

      const acts = document.createElement('div');
      acts.style.cssText = 'display:flex;align-items:center;gap:8px';

      const sw = document.createElement('div');
      sw.className = 'switch' + (f.enabled ? ' on' : '');
      sw.title = f.enabled ? '点一下禁用' : '点一下启用';
      sw.addEventListener('click', async () => {
        try {
          await W.toggleContent({ kind, fileName: f.fileName, instanceId: id });
          fill();
        } catch (e) { toast(e.message); }
      });

      acts.append(sw, iconButton('trash', async () => {
        if (!await confirmDanger('删除文件', `将删除「${f.fileName}」。（会移入回收目录，可以在设置里找回）`, '删除')) return;
        await W.removeContent({ kind, fileName: f.fileName, instanceId: id });
        fill();
        toast('已删除');
      }, '删除', 'capsule sm icon-only'));

      card.appendChild(acts);
      body.appendChild(card);
    }
  }

  async function fillSaves() {
    body.innerHTML = '';
    const saves = await W.instanceSaves(id);
    body.innerHTML = '';
    if (!saves.length) {
      body.appendChild(emptyState('这个实例还没有存档。玩的时候会自动建在这里。'));
      return;
    }
    for (const s of saves) {
      const card = document.createElement('div');
      card.className = 'card';
      const d = new Date(s.mtime);
      card.innerHTML = `<div class="loader-badge">${icon('grass')}</div>
        <div style="flex:1;min-width:0">
          <div class="card-title">${s.name}</div>
          <div class="meta-line">最近修改 ${d.toLocaleDateString()} ${d.toLocaleTimeString().slice(0, 5)}</div>
        </div>`;
      card.appendChild(iconButton('box', () => exportPackFlow(id, { world: s.name }), '把这个世界连同模组打成整合包', 'capsule sm icon-only'));
      card.appendChild(iconButton('trash', async () => {
        if (!await confirmDanger('删除存档', `将删除世界「${s.name}」，不可恢复。`, '删除')) return;
        await W.deleteSave({ id, name: s.name });
        fill();
        toast('存档已删除');
      }, '删除存档', 'capsule sm icon-only'));
      body.appendChild(card);
    }
  }

  // 本地 jar 没有内嵌图标时，主进程按 sha1 去 Modrinth 反查，查到后回填（FCL 同款思路）
  if (W.onContentIcons) {
    W.onContentIcons((payload) => {
      if (!payload || payload.instanceId !== id) return;
      for (const it of payload.items || []) {
        const card = Array.from(body.querySelectorAll('.card')).find(
          (c) => c.dataset.file === it.fileName || c.dataset.file === it.fileName + '.disabled',
        );
        if (!card) continue;
        const cover = card.firstElementChild;
        if (cover && it.icon) {
          const img = document.createElement('img');
          img.dataset.role = 'cover';
          img.referrerPolicy = 'no-referrer';
          img.src = it.icon;
          img.style.cssText = 'width:100%;height:100%;object-fit:cover';
          img.addEventListener('error', () => {});
          cover.innerHTML = '';
          cover.appendChild(img);
        }
        const nameEl = card.querySelector('[data-role="name"]');
        if (nameEl && it.title) nameEl.textContent = it.title;
      }
    });
  }

  function fill() {
    if (tab === 'saves') fillSaves();
    else fillContent(tab);
  }

  buildTabs();
  topBar.append(back, head, tabsBox, accBtn, importBtn, exportBtn, folderBtn);
  page.append(topBar, body);
  fill();
  return page;
}
