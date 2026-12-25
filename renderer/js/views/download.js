// 下载页（原版游戏 / 版本详情 / 安装进度）
import { state, refresh, navigate } from '../app.js';
import { capsule, icon, iconButton, panel, toast, modal, pickList, emptyState, loadingState } from '../ui.js';
import { blockImg, loaderBlock } from '../icons.js';
import { renderContent } from './content.js';
import { ensureJavaPrompt, taskFloat, errorModal } from '../ui.js';
import { renderModpack } from './modpack.js';

const W = window.ael;

const TABS = [
  { id: 'vanilla', label: '原版游戏' },
  { id: 'modpack', label: '整合包' },
  { id: 'mod', label: '模组' },
  { id: 'resourcepack', label: '资源包' },
  { id: 'shader', label: '光影' },
];

const CHECK_ITEMS = [
  { id: 'release', label: '正式版', on: true },
  { id: 'snapshot', label: '测试版', on: true },
  { id: 'old', label: '远古版', on: false },
  { id: 'april', label: '愚人节', on: false },
];

const LOADERS = [
  { id: 'fabric', label: 'Fabric', note: '轻量模组加载器' },
  { id: 'quilt', label: 'Quilt', note: 'Fabric 的分支' },
  { id: 'forge', label: 'Forge', note: '老牌模组加载器' },
  { id: 'neoforge', label: 'NeoForge', note: 'Forge 的社区继任' },
  { id: 'optifine', label: 'OptiFine', note: '优化与光影支持' },
];

const TYPE_TEXT = { release: '正式版', snapshot: '测试版', old_beta: '远古测试版', old_alpha: '远古版' };
const TYPE_BLOCK = { 正式版: 'Grass', 测试版: 'CommandBlock', 远古版: 'CobbleStone', 愚人节版本: 'GoldBlock' };
function versionIcon(v) {
  const byLabel = TYPE_BLOCK[v.label];
  if (byLabel) return blockImg(byLabel);
  if (v.type === 'snapshot') return blockImg('CommandBlock');
  if (v.type === 'old_alpha' || v.type === 'old_beta') return blockImg('CobbleStone');
  return blockImg('Grass');
}

export function renderDownload(data, ctx) {
  const page = document.createElement('div');
  page.className = 'page download-page';
  let tab = 'vanilla';

  const topBar = panel('caps-bar');
  const body = document.createElement('div');
  body.style.cssText = 'flex:1;display:flex;min-height:0;gap:14px';

  function buildTabs() {
    topBar.innerHTML = '';
    for (const t of TABS) {
      topBar.appendChild(capsule({
        label: t.label,
        cls: 'sm',
        selected: tab === t.id,
        onClick: () => {
          tab = t.id;
          buildTabs();
          body.innerHTML = '';
          if (t.id === 'vanilla') return showList();
          if (t.id === 'modpack') return body.appendChild(renderModpack(null, ctx));
          body.appendChild(renderContent(t.id, ctx));
        },
      }));
    }
  }

  /* ---------- 列表视图 ---------- */
  async function showList() {
    body.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:10px;flex:1;min-height:0';

    const filterBar = panel('filter-bar');
    const checks = new Map(CHECK_ITEMS.map((c) => [c.id, { ...c }]));

    for (const [id, item] of checks) {
      const label = document.createElement('div');
      label.className = 'filter-item';
      label.innerHTML = `<span class="check ${item.on ? 'on' : ''}">${icon('check')}</span><span>${item.label}</span>`;
      label.addEventListener('click', () => {
        item.on = !item.on;
        label.querySelector('.check').classList.toggle('on', item.on);
        fill();
      });
      filterBar.appendChild(label);
    }

    const search = document.createElement('div');
    search.className = 'search-box';
    search.innerHTML = `${icon('search')}<input placeholder="搜索版本，例如 1.20.1" />`;
    filterBar.appendChild(search);

    const list = document.createElement('div');
    list.className = 'scroll';
    list.style.cssText = 'display:flex;flex-direction:column;gap:8px;flex:1;padding-right:4px';

    let all = [];
    let keyword = '';
    search.querySelector('input').addEventListener('input', (e) => { keyword = e.target.value.trim().toLowerCase(); fill(); });

    function match(v) {
      if (!checks.get('release').on && v.label === '正式版') return false;
      if (!checks.get('snapshot').on && v.label === '测试版') return false;
      if (!checks.get('old').on && v.label === '远古版') return false;
      if (!checks.get('april').on && v.label === '愚人节版本') return false;
      if (keyword && !v.id.toLowerCase().includes(keyword)) return false;
      return true;
    }

    function fill() {
      list.innerHTML = '';
      const items = all.filter(match);
      if (!items.length) {
        list.appendChild(emptyState(all.length ? '没有匹配的版本' : '正在获取版本清单…'));
        return;
      }
      for (const v of items) {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
          <div class="loader-badge">${versionIcon(v)}</div>
          <div style="flex:1;min-width:0">
            <div class="card-title">${v.id}
              <span class="ver-tag">${v.label || TYPE_TEXT[v.type] || v.type || ''}</span>
            </div>
            <div class="meta-line">${String(v.releaseTime || '').replace('T', ' ').replace('Z', '').slice(0, 19)}</div>
          </div>`;
        const act = document.createElement('div');
        act.style.cssText = 'display:flex;gap:6px';
        act.append(iconButton('right', () => showDetail(v), '查看详情', 'capsule sm icon-only'));
        card.appendChild(act);
        card.addEventListener('click', () => showDetail(v));
        list.appendChild(card);
      }
    }

    wrap.append(filterBar, list);
    body.appendChild(wrap);

    list.appendChild(loadingState());
    try {
      all = await W.listVersions();
      fill();
    } catch (e) {
      list.innerHTML = '';
      list.appendChild(emptyState('获取版本清单失败：' + e.message));
    }
  }

  /* ---------- 详情视图 ---------- */
  function showDetail(v) {
    body.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:10px;flex:1;min-height:0;overflow-y:auto;padding-right:4px';

    const chosen = { fabric: '', quilt: '', forge: '', neoforge: '', optifine: '' };

    const head = panel('detail-head');
    const titleRow = document.createElement('div');
    titleRow.style.cssText = 'display:flex;align-items:center;gap:10px;width:100%';
    const back = iconButton('left', () => showList(), '返回列表', 'capsule sm icon-only');
    const label = document.createElement('div');
    label.textContent = '名称';
    label.style.cssText = 'font-size:13px;font-weight:600;white-space:nowrap';

    const input = document.createElement('input');
    input.className = 'name-input';
    input.value = v.id;

    const dl = capsule({
      label: '下载',
      icon: 'download',
      cls: 'sm selected',
      onClick: async () => {
        const versionId = v.id;
        const name = input.value.trim() || versionId;
        const loader = Object.entries(chosen).find(([, ver]) => ver);
        // 自己发一个任务号并且原样传给主进程：浮窗上的「取消」找的就是这个 key，
        // 两边对不上的话点取消只会弹「任务已经结束」，底下该下的东西照样在下。
        const taskId = (loader ? 'loader-' : 'ver-') + versionId + '-' + Date.now().toString(36);
        const task = taskFloat(
          `安装 ${versionId}${loader ? ' · ' + LOADERS.find((l) => l.id === loader[0]).label : ''}`,
          taskId,
        );
        try {
          await ensureJavaPrompt({ gameVersion: versionId });
          if (loader) {
            const res = await W.installLoader({ kind: loader[0], gameVersion: versionId, loaderVersion: loader[1], name, taskId });
            task.done();
            await refresh('instances');
            state.config.selectedInstance = res.id;
          } else {
            await W.installVanilla({ versionId, officialUrl: v.url, name, taskId });
            task.done();
            await refresh('instances');
            state.config.selectedInstance = versionId;
          }
          toast('安装完成');
        } catch (e) {
          task.done();
          const msg = e.message || String(e);
          if (/已取消/.test(msg)) { toast('已取消安装'); return; }
          await errorModal('安装失败', msg);
        }
      },
    });

    titleRow.append(back, label, input, dl);
    head.appendChild(titleRow);
    wrap.appendChild(head);

    const listBox = document.createElement('div');
    listBox.style.cssText = 'display:flex;flex-direction:column;gap:9px';

    // 加载器互斥表：装了其中一个，其它这几项就标「不兼容」并禁用
    const CONFLICT = {
      fabric: ['forge', 'neoforge', 'optifine'],
      quilt: ['forge', 'neoforge', 'optifine'],
      forge: ['fabric', 'quilt', 'neoforge'],
      neoforge: ['fabric', 'quilt', 'forge'],
      optifine: ['fabric', 'quilt', 'neoforge'],
    };
    const ROWS = [];

    function activeLoader() {
      return LOADERS.find((x) => chosen[x.id]) || null;
    }

    function refreshCompat() {
      const active = activeLoader();
      for (const r of ROWS) {
        const blocked = active && active.id !== r.l.id && (CONFLICT[active.id] || []).includes(r.l.id);
        if (blocked) {
          r.slot.textContent = `与 ${active.label} 不兼容`;
          r.slot.style.color = 'rgba(180,60,50,.85)';
          r.row.style.opacity = '.5';
          r.arrow.style.pointerEvents = 'none';
          r.arrow.style.opacity = '.35';
          r.clear.style.display = 'none';
        } else {
          r.slot.textContent = chosen[r.l.id] || '不安装';
          r.slot.style.color = '';
          r.row.style.opacity = '1';
          r.arrow.style.pointerEvents = 'auto';
          r.arrow.style.opacity = '1';
          r.clear.style.display = chosen[r.l.id] ? '' : 'none';
        }
      }
    }

    for (const l of LOADERS) {
      const row = document.createElement('div');
      row.className = 'card loader-row';
      row.innerHTML = `
        <div class="loader-badge">${loaderBlock(l.id)}</div>
        <div class="lr-info">
          <div class="lr-name">${l.label}</div>
          <div class="lr-sub" data-slot="${l.id}">不安装</div>
        </div>`;

      const acts = document.createElement('div');
      acts.className = 'lr-actions';
      const clear = iconButton('close', (e) => {
        e.stopPropagation();
        chosen[l.id] = '';
        refreshCompat();
        refreshName();
      }, '移除加载器', 'capsule sm icon-only');
      clear.style.display = 'none';

      const arrow = iconButton('right', async () => {
        if (l.id === 'optifine') {
          toast('OptiFine 只能从官网手动下载，装好原版后双击安装包即可');
          return;
        }
        let list = [];
        try {
          list = await W.loaderVersions({ kind: l.id, gameVersion: v.id });
        } catch (e) {
          toast('查询失败：' + e.message);
          return;
        }
        if (!list || !list.length) {
          toast(`这个版本没有可用的 ${l.label}`);
          return;
        }
        // 全部列出 + 可筛选，别只给最新 4 个
        const options = list.map((x, i) => ({
          label: x.version,
          desc: (i === 0 ? '最新 · ' : '') + (x.stable === false ? '测试版' : '稳定版') + ` · 适配 ${v.id}`,
          value: x.version,
        }));
        const pick = await pickList(`选择 ${l.label} 版本（${list.length} 个可用）`, options, chosen[l.id] || '');
        if (!pick) return;
        // 只能挂一个加载器：选了这个就把其它清掉，再按互斥表标不兼容
        for (const k of Object.keys(chosen)) chosen[k] = '';
        chosen[l.id] = pick;
        refreshCompat();
        refreshName();
      }, '选择加载器版本', 'capsule sm icon-only');

      acts.append(clear, arrow);
      row.appendChild(acts);
      listBox.appendChild(row);
      ROWS.push({ l, row, slot: row.querySelector(`[data-slot="${l.id}"]`), arrow, clear });
    }

    refreshCompat();

    function refreshName() {
      const active = Object.entries(chosen).find(([, ver]) => ver);
      const base = v.id;
      input.value = active ? `${base}-${active[0]}` : base;
    }

    wrap.appendChild(listBox);
    body.appendChild(wrap);
  }

  buildTabs();
  page.append(topBar, body);
  if (tab === 'vanilla') showList();
  else if (tab === 'modpack') body.appendChild(renderModpack(null, ctx));
  else body.appendChild(renderContent(tab, ctx));
  return page;
}
