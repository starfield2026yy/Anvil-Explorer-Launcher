// 版本（实例）管理页
import { state, refresh, navigate } from '../app.js';
import { capsule, icon, iconButton, panel, toast, confirmDanger, emptyState } from '../ui.js';
import { typeBlock } from '../icons.js';
import { importPackFlow } from '../importpack.js';
import { exportPackFlow } from '../exportpack.js';

const W = window.ael;

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'other', label: '其他' },
  { id: 'forge', label: 'Forge' },
  { id: 'neoforge', label: 'NeoForge' },
  { id: 'fabric', label: 'Fabric' },
];

function _unusedLoaderIcon(loader) {
  if (loader === 'fabric' || loader === 'quilt') return 'fabric';
  if (loader === 'forge' || loader === 'neoforge') return 'forge';
  return 'grass';
}

export function renderVersions(data, ctx) {
  const page = document.createElement('div');
  page.className = 'page versions-page';

  let active = 'all';

  const bar = panel('caps-bar');
  const listBox = document.createElement('div');
  listBox.className = 'scroll versions-page';
  listBox.style.cssText = 'display:flex;flex-direction:column;gap:9px;flex:1;padding-right:4px;padding-bottom:6px';

  function buildFilters() {
    bar.innerHTML = '';
    for (const f of FILTERS) {
      bar.appendChild(capsule({
        label: f.label,
        selected: active === f.id,
        cls: 'sm',
        onClick: () => { active = f.id; buildFilters(); fill(); },
      }));
    }
  }

  function match(inst) {
    if (active === 'all') return true;
    if (active === 'other') return !['forge', 'neoforge', 'fabric'].includes(inst.loader);
    return inst.loader === active;
  }

  function buildCard(inst) {
    // 实例名常常就是版本号（"1.16.5"），再在下面重复一遍就成了 "1.16.5 / 1.16.5 · 原版"
    const nameIsVersion = !inst.name || inst.name === inst.version;
    const loaderBit = `${inst.loader === 'vanilla' ? '原版' : inst.loader}${inst.loaderVersion ? ' ' + inst.loaderVersion : ''}`;
    const metaBits = [nameIsVersion ? '' : inst.version, loaderBit, `${inst.modCount || 0} 个模组`].filter(Boolean);
    const card = document.createElement('div');
    card.className = `card ${inst.id === state.config.selectedInstance ? 'selected' : ''}`;
    card.innerHTML = `
      <div class="acc-radio ${inst.id === state.config.selectedInstance ? '' : ''}"></div>
      <div class="loader-badge" style="overflow:hidden">${inst.icon
        ? `<img src="/media/${inst.icon}" alt="" style="width:100%;height:100%;object-fit:cover" onerror="this.remove()" />`
        : typeBlock(inst)}</div>
      <div style="flex:1;min-width:0">
        <div class="card-title">${inst.name}</div>
        <div class="meta-line">${metaBits.join(' · ')}</div>
      </div>`;
    if (inst.id === state.config.selectedInstance) card.querySelector('.acc-radio').style.cssText =
      'background:#111;border-color:#111';

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:6px';
    actions.append(
      iconButton('box', (e) => {
        e.stopPropagation();
        exportPackFlow(inst.id);
      }, '导出整合包', 'capsule sm icon-only'),
      iconButton('gear', (e) => {
        e.stopPropagation();
        navigate('instance', inst.id);
      }, '管理模组 / 世界 / 资源包 / 光影', 'capsule sm icon-only'),
      iconButton('trash', async () => {
        if (!await confirmDanger('删除实例', `将删除实例「${inst.name}」及其版本文件。`, '删除')) return;
        await W.deleteInstance(inst.id);
        await refresh('instances');
        state.config.selectedInstance = state.instances[0]?.id || '';
        navigate('versions');
        toast('实例已删除');
      }, '删除实例', 'capsule sm icon-only'),
    );
    card.appendChild(actions);

    card.addEventListener('click', async (e) => {
      if (e.target.closest('.capsule')) return;
      state.config.selectedInstance = inst.id;
      await W.setConfig('selectedInstance', inst.id);
      listBox.querySelectorAll('.card').forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      card.querySelector('.acc-radio').style.cssText = 'background:#111;border-color:#111';
      toast('已选择 ' + inst.name);
    });
    return card;
  }

  function fill() {
    listBox.innerHTML = '';
    const items = state.instances.filter(match);
    if (!items.length) {
      listBox.appendChild(emptyState(state.instances.length
        ? '当前筛选条件下没有实例'
        : '还没有实例，去「下载」页安装一个 Minecraft 版本'));
      return;
    }
    for (const inst of items) listBox.appendChild(buildCard(inst));
  }

  // 导入整合包：走统一的导入流程（认版本 → 必要时补选 → 装原版 + 加载器 + 铺文件）
  const importBtn = capsule({
    label: '导入整合包', icon: 'download', cls: 'sm', onClick: () => { importPackFlow(); },
  });
  bar.appendChild(importBtn);

  buildFilters();
  fill();
  page.append(bar, listBox);
  return page;
}
