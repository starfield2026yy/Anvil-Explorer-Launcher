// 内容市场：模组 / 资源包 / 光影（数据来自 Modrinth）
import { state, refresh } from '../app.js';
import { acquireImport, releaseImport } from '../importpack.js';
import { capsule, icon, toast, emptyState, loadingState, iconButton, panel, pickList, ensureJavaPrompt, taskFloat } from '../ui.js';

const W = window.ael;

const KIND_TITLE = {
  mod: '模组',
  resourcepack: '资源包',
  shader: '光影',
  modpack: '整合包',
};

function currentInstance() {
  return state.instances.find((i) => i.id === state.config.selectedInstance) || state.instances[0] || null;
}

function fmtDownloads(n) {
  if (!n && n !== 0) return '';
  if (n >= 1e8) return (n / 1e8).toFixed(2) + '亿';
  if (n >= 1e4) return (n / 1e4).toFixed(0) + '万';
  return String(n);
}

const CAT_LABEL = {
  library: '支持库', api: 'API', optimization: '优化', utility: '实用', decoration: '装饰',
  adventure: '冒险', worldgen: '世界生成', storage: '存储', technology: '科技', magic: '魔法',
  equipment: '装备', mobs: '生物', food: '食物', building: '建筑', management: '管理',
  structure: '结构', biome: '群系', transportation: '运输', 'game-mechanics': '机制',
  cosmetics: '外观', shaders: '光影', fonts: '字体', modded: '模组', tweaks: '调整',
};

const SOURCE_LABEL = { modrinth: 'Modrinth', curseforge: 'CurseForge' };


function depHint(v) {
  const n = (v.dependencies || []).filter((d) => d.type === 'required').length;
  return n ? ` · 需要 ${n} 个前置` : '';
}

/** 前置弹层：列名字，可单个跳转、可一键全装 */
function showDeps(deps, kind, instanceId, onJump, opts = {}) {
  const rootVersionId = typeof opts === 'string' ? opts : opts.rootVersionId;
  const cf = typeof opts === 'object' && opts && opts.cf;
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.style.cssText = 'width:min(460px,90%)';
    wrap.innerHTML = `<h3>这个版本需要前置</h3>
      <p>前置没装的话，进游戏可能直接崩或者模组不生效。</p>
      <div class="dep-list" style="display:flex;flex-direction:column;gap:8px;margin:12px 0"></div>
      <div class="modal-actions"></div>`;

    const listBox = wrap.querySelector('.dep-list');
    const chosen = new Set(deps.map((d) => d.projectId));

    deps.forEach((d) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.5)';
      const iconBox = document.createElement('div');
      iconBox.style.cssText = 'width:28px;height:28px;border-radius:6px;overflow:hidden;display:grid;place-items:center;flex:0 0 auto';
      if (d.icon) {
        const img = document.createElement('img');
        img.src = d.icon; img.style.cssText = 'width:100%;height:100%;object-fit:cover';
        iconBox.appendChild(img);
      } else iconBox.innerHTML = icon('box');
      const name = document.createElement('div');
      name.style.cssText = 'flex:1;font-size:12.5px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      name.textContent = d.title + (d.depth > 1 ? '（二级前置）' : '');
      if (d.depth > 1) name.style.paddingLeft = '8px';
      const check = document.createElement('span');
      check.className = 'check on';
      check.innerHTML = icon('check');
      row.append(iconBox, name, check);
      row.style.cursor = 'pointer';
      row.addEventListener('click', () => {
        if (chosen.has(d.projectId)) { chosen.delete(d.projectId); check.classList.remove('on'); }
        else { chosen.add(d.projectId); check.classList.add('on'); }
      });
      listBox.appendChild(row);
    });

    const close = (v) => { root.classList.remove('on'); root.innerHTML = ''; resolve(v); };
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.addEventListener('click', () => close(null));

    const actions = wrap.querySelector('.modal-actions');
    const btnAll = capsule({
      label: deps.length > 2 ? '全部装好（含二级）' : '安装勾选的前置', cls: 'sm selected',
      onClick: async () => {
        btnAll.querySelector('span').textContent = '安装中';
        try {
          if (cf) {
            for (const d of deps.filter((x) => chosen.has(x.projectId))) {
              await W.installContentCFDep({ projectId: d.projectId, kind, instanceId });
            }
          } else if (rootVersionId) {
            await W.installDependencyTree({ versionId: rootVersionId, kind, instanceId });
          } else {
            for (const d of deps.filter((x) => chosen.has(x.projectId))) {
              await W.installDependency({ projectId: d.projectId, kind, instanceId });
            }
          }
          close(true);
          toast('前置已装好，继续安装本体');
        } catch (e) {
          toast('前置安装失败：' + e.message);
          btnAll.querySelector('span').textContent = '安装勾选的前置';
        }
      },
    });
    const btnJump = capsule({ label: deps.length === 1 ? '去它页面' : '去第一个前置', cls: 'sm', onClick: () => {
      close(null);
      if (onJump) onJump(deps[0]);
    } });
    actions.append(btnJump, capsule({ label: '跳过前置', cls: 'sm', onClick: () => close(true) }), capsule({ label: '取消', cls: 'sm', onClick: () => close(null) }));
    actions.appendChild(btnAll);

    root.innerHTML = '';
    root.appendChild(mask);
    root.appendChild(wrap);
    root.classList.add('on');
  });
}

export function renderContent(kind, ctx) {
  const box = document.createElement('div');
  box.style.cssText = 'display:flex;flex-direction:column;gap:10px;flex:1;min-height:0';

  const inst = currentInstance();
  const instanceId = inst ? inst.id : '';
  const gameVersion = inst ? inst.version : '';
  const loader = inst && inst.loader !== 'vanilla' ? inst.loader : '';

  /* ---------- 搜索条 ---------- */
  const bar = panel('filter-bar');
  const search = document.createElement('div');
  search.className = 'search-box';
  search.style.flex = '1';
  search.innerHTML = `${icon('search')}<input placeholder="搜索${KIND_TITLE[kind]}，例如 ${kind === 'shader' ? 'complementary' : kind === 'resourcepack' ? 'faithful' : kind === 'modpack' ? 'fabulously' : 'sodium'}" />`;
  bar.appendChild(search);

  let source = 'all';
  const srcBtn = capsule({ label: '聚合搜索', icon: 'search', cls: 'sm', title: '切换下载源', onClick: async () => {
    const pick = await pickList('下载源', [
      { label: 'Modrinth', desc: '开源、不需要 Key，更新快', value: 'modrinth' },
      { label: 'CurseForge', desc: '体量最大，需要在设置里填 API Key', value: 'curseforge' },
    ], source === 'all' ? 'all' : source, { label: '聚合搜索', desc: '两个源一起搜，按下载量排', value: 'all' });
    if (pick === null) return;
    source = pick;
    page = 0;
    srcBtn.querySelector('span').textContent = source === 'all' ? '聚合搜索' : SOURCE_LABEL[source];
    load();
  } });
  bar.appendChild(srcBtn);
  bar.appendChild(iconButton('refresh', () => { page = 0; load(); }, '重新加载列表', 'capsule sm icon-only'));

  const hint = document.createElement('div');
  hint.style.cssText = 'font-size:11.5px;color:rgba(24,25,29,.55);white-space:nowrap;padding:0 4px 0 12px;display:flex;align-items:center;flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;max-width:38%';
  const hintText = inst
    ? [inst.name && inst.name !== inst.version ? inst.name : '', inst.version, loader].filter(Boolean).join(' · ')
    : '还没有实例';
  hint.textContent = hintText;
  hint.title = hintText;

  const list = document.createElement('div');
  list.className = 'scroll';
  list.style.cssText = 'display:flex;flex-direction:column;gap:8px;flex:1;min-height:0;padding-right:4px';

  bar.append(search, hint);

  let query = '';
  let timer = null;
  const PAGE = 24;
  let page = 0;
  let lastTotal = 0;
  let stuckTimer = null;

  // 底部翻页：结果一页 24 条，底下给左右箭头
  const pager = panel('caps-bar');
  pager.style.cssText = 'position:sticky;bottom:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;flex:0 0 auto;padding:6px 12px;margin-top:auto;backdrop-filter:blur(14px)';
  const prevBtn = iconButton('left', () => { if (page > 0) { page--; load(); } }, '上一页', 'capsule sm icon-only');
  const nextBtn = iconButton('right', () => { page++; load(); }, '下一页', 'capsule sm icon-only');
  const pagerInfo = document.createElement('div');
  pagerInfo.style.cssText = 'font-size:11.5px;color:rgba(24,25,29,.6);flex:1;text-align:center;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  pager.append(prevBtn, pagerInfo, nextBtn);
  box.append(bar, list);

  function paintPager(count) {
    const from = count ? page * PAGE + 1 : 0;
    const to = page * PAGE + count;
    pagerInfo.textContent = count
      ? `第 ${page + 1} 页 · 本页 ${count} 个${lastTotal ? ` / 共约 ${lastTotal} 个` : ''}`
      : `第 ${page + 1} 页 · 这一页没有内容`;
    const dim = (btn, off) => {
      btn.style.opacity = off ? '.35' : '1';
      btn.style.pointerEvents = off ? 'none' : 'auto';
    };
    dim(prevBtn, page === 0);
    const hasMore = lastTotal ? (page + 1) * PAGE < lastTotal : count >= PAGE;
    dim(nextBtn, !hasMore);
  }

  async function load() {
    list.innerHTML = '';
    list.appendChild(loadingState());
    try {
      const res = await W.searchContent({ query, kind, gameVersion, loader, limit: PAGE, offset: page * PAGE, source });
      lastTotal = res.total || 0;
      list.innerHTML = '';
      if (!res.hits.length) {
        if (page > 0) {
          // 翻过头了（比如换了源/搜索结果变少），退回去
          page = Math.max(0, page - 1);
          return load();
        }
        list.appendChild(emptyState(query ? '没搜到相关项目' : '这里暂时没有内容'));
        paintPager(0);
        return;
      }
      for (const p of res.hits) {
        const card = document.createElement('div');
        card.className = 'card';
        const iconBox = document.createElement('div');
        iconBox.className = 'loader-badge';
        iconBox.style.cssText = 'width:46px;height:46px;border-radius:11px;overflow:hidden;flex:0 0 auto;display:grid;place-items:center;background:rgba(255,255,255,.55)';
        if (p.icon) {
          const img = document.createElement('img');
          img.src = p.icon;
          img.alt = p.title || '';
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
          img.style.cssText = 'width:100%;height:100%;object-fit:cover';
          img.addEventListener('error', () => { iconBox.innerHTML = icon('box'); });
          iconBox.appendChild(img);
        } else {
          iconBox.innerHTML = icon('box');
        }

        const text = document.createElement('div');
        text.style.cssText = 'flex:1;min-width:0';
        const titleRow = document.createElement('div');
        titleRow.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0';
        const title = document.createElement('div');
        title.className = 'card-title';
        title.style.cssText = 'flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
        title.textContent = p.title;
        titleRow.appendChild(title);

        const tags = document.createElement('div');
        tags.style.cssText = 'display:flex;gap:5px;flex:0 0 auto;overflow:hidden';
        const tagList = [];
        for (const l of (p.loaders || []).slice(0, 2)) tagList.push(l);
        for (const c of (p.categories || []).slice(0, 2)) {
          const label = CAT_LABEL[c] || (kind === 'mod' && c === 'library' ? '支持库' : '');
          if (label) tagList.push(label);
        }
        for (const t of tagList.slice(0, 3)) {
          const chip = document.createElement('span');
          chip.className = 'tag-chip';
          chip.textContent = t;
          tags.appendChild(chip);
        }
        titleRow.appendChild(tags);

        const desc = document.createElement('div');
        desc.className = 'meta-line';
        desc.style.cssText = 'display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden';
        desc.textContent = [p.downloads ? fmtDownloads(p.downloads) + ' 次下载' : '', p.description || ''].filter(Boolean).join(' · ');
        text.append(titleRow, desc);

        const tail = document.createElement('div');
        tail.style.cssText = 'display:flex;align-items:center;gap:8px;flex:0 0 auto';
        if (p.source) {
          const badge = document.createElement('span');
          badge.className = 'src-badge ' + p.source;
          badge.textContent = SOURCE_LABEL[p.source] || p.source;
          tail.appendChild(badge);
        }
        tail.append(iconButton('right', () => openDetail(p), '查看版本', 'capsule sm icon-only'));

        card.append(iconBox, text, tail);
        card.addEventListener('click', () => openDetail(p));
        list.appendChild(card);
      }
      list.appendChild(pager);
      clearTimeout(stuckTimer);
      paintPager(res.hits.length);
    } catch (e) {
      clearTimeout(stuckTimer);
      list.innerHTML = '';
      list.appendChild(emptyState('搜索失败：' + (e.message || e)));
      paintPager(0);
    }
  }

  search.querySelector('input').addEventListener('input', (e) => {
    query = e.target.value.trim();
    page = 0;
    clearTimeout(timer);
    timer = setTimeout(load, 420);
  });

  /* ---------- 详情：选版本 ---------- */
  async function openDetail(project) {
    box.innerHTML = '';

    const backBar = panel('caps-bar');
    backBar.style.cssText = 'padding:8px 14px;display:flex;align-items:center;gap:12px';
    const back = capsule({ label: '返回', icon: 'left', cls: 'sm', onClick: () => {
      box.innerHTML = '';
      bar.append(search, hint);
  box.append(bar, list, pager);
    } });
    const name = document.createElement('div');
    name.style.cssText = 'font-size:14px;font-weight:650';
    name.textContent = project.title;
    backBar.append(back, name);

    const descBox = panel('caps-bar');
    descBox.style.cssText = 'padding:9px 16px';
    const desc = document.createElement('div');
    desc.style.cssText = 'font-size:12.5px;line-height:1.65;color:rgba(24,25,29,.72)';
    desc.textContent = project.description || '';
    descBox.appendChild(desc);

    const vlist = document.createElement('div');
    vlist.className = 'scroll';
    vlist.style.cssText = 'display:flex;flex-direction:column;gap:8px;flex:1;padding-right:4px';

    box.append(backBar, descBox, vlist);
    vlist.appendChild(loadingState());

    let versions = [];
    try {
      versions = await W.contentVersions({ projectId: project.id || project.slug, kind, gameVersion, loader, source: project.source || 'modrinth' });
    } catch (e) {
      vlist.innerHTML = '';
      vlist.appendChild(emptyState('获取版本失败：' + (e.message || e)));
      return;
    }

    vlist.innerHTML = '';
    if (!versions.length) {
      vlist.appendChild(emptyState(`${inst ? inst.version : '当前'} 下没有适配的版本`));
      return;
    }

    for (const v of versions) {
      const row = document.createElement('div');
      row.className = 'card';
      row.innerHTML = `
        <div class="loader-badge">${icon('box')}</div>
        <div style="flex:1;min-width:0">
          <div class="card-title">${v.versionNumber}${v.releaseType === 'release' ? '' : `<span style="font-size:11px;font-weight:500;color:rgba(17,18,20,.55);margin-left:8px">${v.releaseType}</span>`}</div>
          <div class="meta-line">${(v.gameVersions || []).slice(-3).join(', ')} · ${(v.loaders || []).join(' / ')}${depHint(v)}</div>
        </div>`;
      const btn = capsule({
        label: '下载',
        icon: 'download',
        cls: 'sm',
        onClick: async () => {
          if (!instanceId && kind !== 'modpack') return toast('先选一个实例，内容要装进具体实例');
          btn.classList.add('selected');
          btn.querySelector('span').textContent = '检查前置';
          try {
            const isCF = (project.source || 'modrinth') === 'curseforge';
            if (isCF && kind === 'modpack') return toast('CurseForge 整合包这一版还不支持，先用 Modrinth 的 .mrpack');
            let deps = [];
            if (kind === 'mod' || kind === 'shader' || kind === 'resourcepack') {
              try {
                deps = isCF ? await W.contentCfDeps({ version: v }) : await W.contentDependencyTree({ versionId: v.id });
              } catch {}
            }
            if (deps.length) {
              const go = await showDeps(deps, kind, instanceId, (d) => openDetail({ id: d.projectId, slug: d.slug, title: d.title, description: '' }), { rootVersionId: isCF ? null : v.id, cf: isCF });
              if (!go) {
                btn.classList.remove('selected');
                btn.querySelector('span').textContent = '下载';
                return;
              }
            }
            const taskId = kind === 'modpack' ? acquireImport() : '';
            if (kind === 'modpack' && !taskId) { toast('正在装另一个整合包，等它完成或先取消', 3000); return; }
            btn.querySelector('span').textContent = '下载中';
            const task = taskFloat(`安装 ${project.title || v.fileName || ''}`, taskId || '');
            try {
              if (kind === 'modpack') {
                await ensureJavaPrompt({ gameVersion });
                await W.installModpackFromModrinth({ projectId: project.id || project.slug, versionId: v.id, gameVersion, taskId });
                await refresh('instances');
              } else if (isCF) {
                await W.installContentCF({ version: v, kind, instanceId });
              } else {
                await W.installContent({ kind, projectId: project.id || project.slug, versionId: v.id, instanceId });
              }
              task.update(1, '安装完成');
            } finally { task.done(); if (taskId) releaseImport(taskId); }
            toast(`已安装 ${v.fileName || v.versionNumber}`);
            btn.querySelector('span').textContent = '已安装';
          } catch (e) {
            toast('下载失败：' + (e.message || e));
            btn.classList.remove('selected');
            btn.querySelector('span').textContent = '下载';
          }
        },
      });
      row.appendChild(btn);
      vlist.appendChild(row);
    }
  }

  load();
  ctx.cleanup(() => { clearTimeout(timer); clearTimeout(stuckTimer); });
  return box;
}
