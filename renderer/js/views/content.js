// 内容市场：模组 / 资源包 / 光影（数据来自 Modrinth）
import { state, refresh, navigate } from '../app.js';
import { acquireImport, releaseImport } from '../importpack.js';
import { capsule, icon, toast, emptyState, loadingState, iconButton, panel, pickList, ensureJavaPrompt, taskFloat, isCancel } from '../ui.js';

const W = window.ael;

// 记住用户在下载页选的筛选条件（null = 跟随当前实例）
let filterOverride = null;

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
  const cfVersion = typeof opts === 'object' && opts ? opts.cfVersion : null;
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
      name.textContent = d.title + (d.depth > 1 ? `（${d.depth > 2 ? d.depth + ' 级' : '二级'}前置）` : '');
      if (d.depth > 1) name.style.paddingLeft = '8px';
      // 后端（curseforge.depTree）没给这个前置找到适配所选 MC 版本 / 加载器的文件时，fileName 是空串。
      // 这种行默认不勾、点不动——先算出 missing，再建 check，绝不能反过来先碰 check（那会是 TDZ）。
      const missing = !!(d && d.fileName === '');
      if (missing) {
        name.textContent += ' · 没找到适配版本';
        name.style.color = 'rgba(24,25,29,.55)';
        chosen.delete(d.projectId);
      }
      const check = document.createElement('span');
      check.className = missing ? 'check' : 'check on';
      check.innerHTML = icon('check');
      row.append(iconBox, name, check);
      row.style.cursor = missing ? 'default' : 'pointer';
      if (missing) {
        row.title = '这个版本没有适配的文件，先去它的页面手动看看';
      } else {
        row.addEventListener('click', () => {
          if (chosen.has(d.projectId)) { chosen.delete(d.projectId); check.classList.remove('on'); }
          else { chosen.add(d.projectId); check.classList.add('on'); }
        });
      }
      listBox.appendChild(row);
    });

    const close = (v) => { root.classList.remove('on'); root.innerHTML = ''; resolve(v); };
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.addEventListener('click', () => close(null));

    const actions = wrap.querySelector('.modal-actions');
    const btnAll = capsule({
      label: deps.some((d) => d.depth > 1) ? '全部装好（含前置的前置）' : '安装勾选的前置', cls: 'sm selected',
      onClick: async () => {
        if (!chosen.size) {
          // 全都「没找到适配版本」时别假装装好了：那会让人以为前置齐了，进游戏照样崩
          toast('这些前置在当前 MC 版本 / 加载器下都没有可用文件，点「去它页面」手动挑一个，或者换个游戏版本再试', 6000);
          return;
        }
        btnAll.querySelector('span').textContent = '安装中';
        try {
          if (cf) {
            const ids = deps.filter((x) => chosen.has(x.projectId)).map((x) => x.projectId);
            const r = await W.installContentCFDeps({ version: cfVersion, kind, instanceId, projectIds: ids });
            if (r && r.failed && r.failed.length) toast(`有 ${r.failed.length} 个前置没装成：${r.failed[0]}`, 5000);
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
  // 筛选条件放进模块变量：模组 / 资源包 / 光影 是同一个视图反复挂载的，
  // 以前切个 tab 就退回默认实例的版本
  const saved = filterOverride || {
    curInstId: inst ? inst.id : '',
    gameVersion: inst ? inst.version : '',
    loader: inst && inst.loader !== 'vanilla' ? inst.loader : '',
  };
  let gameVersion = saved.gameVersion;
  let loader = saved.loader;
  let curInstId = saved.curInstId;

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
    ], source === 'all' ? 'all' : source, { label: '聚合搜索', desc: '两个源一起搜，按下载量排', value: 'all' }, { confirm: true });
    if (pick === null) return;
    source = pick;
    page = 0;
    srcBtn.querySelector('span').textContent = source === 'all' ? '聚合搜索' : SOURCE_LABEL[source];
    load();
  } });
  bar.appendChild(srcBtn);
  bar.appendChild(iconButton('refresh', () => { page = 0; load(); }, '重新加载列表', 'capsule sm icon-only'));

  // 当前筛选的游戏版本：以前这里是一段没有边框的裸文字（"1.16.5"），
  // 看着像漏渲染，用户也不知道它是筛选条件。做成可点的胶囊
  const verChip = capsule({ label: '全部版本', icon: 'box', cls: 'sm', onClick: () => openVersionPicker() });
  function paintChip() {
    const label = gameVersion ? `${gameVersion}${loader ? ' · ' + loader : ''}` : '全部版本';
    verChip.querySelector('span').textContent = label;
    verChip.title = gameVersion ? `当前只看 ${label} 的内容，点一下换版本` : '不限游戏版本，点一下选';
  }

  async function openVersionPicker() {
    const items = state.instances.map((i) => ({
      label: `${i.version}${i.loader && i.loader !== 'vanilla' ? ' · ' + i.loader : ' · 原版'}`,
      desc: i.name && i.name !== i.version ? i.name : (i.id === state.config.selectedInstance ? '当前实例' : ''),
      value: i.id,
    }));
    if (!items.length) {
      toast('还没有实例，先在「下载」页装一个版本');
      return;
    }
    const pick = await pickList('筛选游戏版本', items, curInstId, { label: '全部版本', desc: '不限版本和加载器', value: '' }, { confirm: true });
    if (pick === null) return;
    if (pick === '') {
      gameVersion = ''; loader = ''; curInstId = '';
    } else {
      const it = state.instances.find((x) => x.id === pick);
      if (!it) return;
      gameVersion = it.version;
      loader = it.loader && it.loader !== 'vanilla' ? it.loader : '';
      curInstId = pick;
    }
    filterOverride = { gameVersion, loader, curInstId };
    paintChip();
    page = 0;
    load();
  }
  paintChip();

  const list = document.createElement('div');
  list.className = 'scroll';
  list.style.cssText = 'display:flex;flex-direction:column;gap:8px;flex:1;min-height:0;padding-right:4px;padding-bottom:6px';

  bar.append(search, verChip);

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
  // 分页条在滚动区外面：塞进 .scroll 里的话 sticky 会吸附在 padding-box 上，
  // 停在离底边 62px 的地方，内容从它下面穿过去
  box.append(bar, list, pager);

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
      clearTimeout(stuckTimer);
      paintPager(res.hits.length);
    } catch (e) {
      clearTimeout(stuckTimer);
      list.innerHTML = '';
      list.appendChild(errorCard(e));
      paintPager(0);
    }
  }

  // IPC 传上来的错误带一层 "Error invoking remote method 'content:search': Error:"，
  // 这层前缀对玩家没有意义，先剥掉
  function cleanErr(e) {
    let msg = String((e && e.message) || e || '未知错误');
    for (let i = 0; i < 4; i++) {
      const next = msg
        .replace(/^Error invoking remote method '[^']*':\s*/i, '')
        .replace(/^Error:\s*/i, '');
      if (next === msg) break;
      msg = next;
    }
    return msg.trim();
  }

  // 出错不再是壁纸上的一行灰字：给一张卡片，该修什么就放一个按钮
  function errorCard(e) {
    const msg = cleanErr(e);
    const needKey = /curseforge/i.test(msg) && /(key|密钥|令牌)/i.test(msg);
    const card = document.createElement('div');
    card.className = 'card';
    card.style.cssText = 'align-items:flex-start;gap:12px;cursor:default;padding:16px 18px;flex-direction:column';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;gap:10px';
    const badge = document.createElement('div');
    badge.className = 'loader-badge';
    badge.style.cssText = 'width:38px;height:38px;border-radius:10px;display:grid;place-items:center;background:rgba(255,255,255,.6)';
    badge.innerHTML = icon(needKey ? 'gear' : 'box');
    const titles = document.createElement('div');
    const h = document.createElement('div');
    h.className = 'card-title';
    h.textContent = needKey ? 'CurseForge 需要 API Key' : '搜索失败';
    const sub = document.createElement('div');
    sub.className = 'meta-line';
    sub.textContent = needKey
      ? 'CurseForge 的接口必须带 Key 才能查。填一次就一直在，也可以先用 Modrinth。'
      : msg.split('\n')[0].slice(0, 120);
    titles.append(h, sub);
    head.append(badge, titles);

    card.appendChild(head);

    if (!needKey) {
      const detail = document.createElement('div');
      detail.style.cssText = 'font-size:12px;line-height:1.7;color:rgba(24,25,29,.62);white-space:pre-wrap;word-break:break-word;max-height:180px;overflow:auto;width:100%';
      detail.textContent = msg;
      card.appendChild(detail);
    }

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    if (needKey) {
      actions.append(capsule({ label: '去设置填 Key', icon: 'gear', cls: 'sm selected', onClick: () => navigate('settings') }));
      if (source !== 'modrinth') {
        actions.append(capsule({ label: '改用 Modrinth', cls: 'sm', onClick: () => {
          source = 'modrinth';
          srcBtn.querySelector('span').textContent = SOURCE_LABEL[source];
          page = 0;
          load();
        } }));
      }
    }
    actions.append(capsule({ label: '重试', icon: 'refresh', cls: 'sm', onClick: () => load() }));
    card.appendChild(actions);
    return card;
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
      bar.append(search, verChip);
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
            if (isCF && kind === 'modpack') return toast('CurseForge 整合包请在它的页面下载 zip，再直接拖进启动器窗口导入（自动识别 manifest.json）', 6000);
            let deps = [];
            if (kind === 'mod' || kind === 'shader' || kind === 'resourcepack') {
              try {
                deps = isCF
                  ? await W.contentCfDeps({ version: v, kind, instanceId })
                  : await W.contentDependencyTree({ versionId: v.id });
              } catch {}
            }
            if (deps.length) {
              const go = await showDeps(deps, kind, instanceId, (d) => openDetail({ id: d.projectId, slug: d.slug, title: d.title, description: '' }), { rootVersionId: isCF ? null : v.id, cf: isCF, cfVersion: isCF ? v : null });
              if (!go) {
                btn.classList.remove('selected');
                btn.querySelector('span').textContent = '下载';
                return;
              }
            }
            let taskId = kind === 'modpack' ? acquireImport() : '';
            if (kind === 'modpack' && !taskId) {
              // 上一次整合包任务还挂着？先把它停掉，再接着装这次的。
              try { await window.ael.cancelTask('modpack'); } catch {}
              await new Promise((r) => setTimeout(r, 300));
              taskId = acquireImport();
            }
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
              // 装完要重读实例：版本页的「N 个模组」是从实例列表里取的，
              // 不刷新就会出现「刚装完 Sodium，还显示 0 个模组」
              await refresh('instances');
              task.update(1, '安装完成');
            } finally { task.done(); if (taskId) releaseImport(taskId); }
            toast(`已安装 ${v.fileName || v.versionNumber}`);
            btn.querySelector('span').textContent = '已安装';
          } catch (e) {
            toast(isCancel(e) ? '已取消' : '下载失败：' + (e.message || e));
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
