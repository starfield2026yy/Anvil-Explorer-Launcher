// 应用外壳：状态、导航、壁纸、路由
import { icon, capsule, toast } from './ui.js';
import { renderStart } from './views/start.js';
import { renderAccounts } from './views/accounts.js';
import { renderVersions } from './views/versions.js';
import { renderDownload } from './views/download.js';
import { renderLink } from './views/link.js';
import { renderSettings } from './views/settings.js';
import { renderInstance } from './views/instance.js';
import { openSkinLibrary } from './views/skinlib.js';
import { importPackFlow } from './importpack.js';
import { initLang, translateDom, getLang } from './i18n.js';

export const state = {
  config: {},
  accounts: [],
  instances: [],
  java: [],
  wallpapers: [],
  gameDir: '',
  // 版本信息由主进程 bootstrap 下发：对外 1.0.0（package.json）+ 构建号（CHANGELOG 的 vN）
  appVersion: '',
  appBuild: 0,
  page: 'start',
  pageData: null,
  cleanups: [],
};

const W = window.ael;

const NAV = [
  { id: 'start', label: '开始', icon: 'play' },
  { id: 'download', label: '下载', icon: 'download' },
  { id: 'versions', label: '版本', icon: 'box' },
  { id: 'link', label: '联机', icon: 'link' },
  { id: 'settings', label: '设置', icon: 'gear' },
];

const VIEWS = {
  start: renderStart,
  accounts: renderAccounts,
  versions: renderVersions,
  download: renderDownload,
  link: renderLink,
  settings: renderSettings,
  instance: renderInstance,
};

const SITE_URL = 'https://anvil-explorer-launcher.netlify.app/';
const REPO_URL = 'https://github.com/starfield2026yy/Anvil-Explorer-Launcher';

// 侧边栏左下角的三条杠：点名一个小浮层，再点一次收起。
// 浮层挂在侧边栏外面（#side-pop，position:fixed），所以不会撑开或遮住导航。
let sideMenuBound = false;
/** 三条杠浮层里的几项；标签单独抽出来，切语言时可以重画 */
const SIDE_ITEMS = [
  { label: '用户', icon: 'user', run: () => navigate('accounts') },
  { label: '皮肤库', icon: 'shirt', run: () => openSkinLibraryHere() },
  { label: '官网', icon: 'globe', run: () => { try { window.ael.openUrl(SITE_URL); } catch {} } },
  { label: '仓库', icon: 'repo', run: () => { try { window.ael.openUrl(REPO_URL); } catch {} } },
];

function renderSideMenu() {
  const pop = document.getElementById('side-pop');
  if (!pop) return;
  pop.innerHTML = '';
  for (const it of SIDE_ITEMS) {
    const row = document.createElement('div');
    row.className = 'sp-item';
    row.setAttribute('role', 'menuitem');
    row.tabIndex = 0;
    row.innerHTML = `<svg class="icon" viewBox="0 0 24 24"><use href="#i-${it.icon}"/></svg><span>${it.label}</span>`;
    const go = () => {
      // 收起按钮的行内写法（closePop 在 bindSideMenu 里，这里不依赖它）
      pop.classList.remove('on');
      const btn = document.getElementById('side-menu');
      if (btn) { btn.classList.remove('on'); btn.setAttribute('aria-expanded', 'false'); }
      it.run();
    };
    row.addEventListener('click', go);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    pop.appendChild(row);
  }
  try { translateDom(pop); } catch {}
}

function bindSideMenu() {
  if (sideMenuBound) return;
  const btn = document.getElementById('side-menu');
  const pop = document.getElementById('side-pop');
  if (!btn || !pop) return;
  sideMenuBound = true;

  // 只画一次：以前这里先 renderSideMenu() 又把同一组菜单手动 append 一遍，
  // 结果三条杠里每一项都出现两次（用户 / 皮肤库 / 官网 / 仓库 各两遍）
  const closePop = () => {
    pop.classList.remove('on');
    btn.classList.remove('on');
    btn.setAttribute('aria-expanded', 'false');
  };
  const openPop = () => {
    pop.classList.add('on');
    btn.classList.add('on');
    btn.setAttribute('aria-expanded', 'true');
  };
  renderSideMenu();
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pop.classList.contains('on')) closePop(); else openPop();
  });
  // 点浮层以外的地方收起：浮层很小，别让人非点按钮不可
  document.addEventListener('pointerdown', (e) => {
    if (!pop.classList.contains('on')) return;
    if (pop.contains(e.target) || btn.contains(e.target)) return;
    closePop();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
  window.addEventListener('blur', closePop);
}

/**
 * 三条杠里的「皮肤库」：皮肤是挂在账号上的，没账号就没地方换，先领去建号。
 */
export function openSkinLibraryHere() {
  // 三条杠里的皮肤库：目标是「当前这个实例真正会用到的账号」，
  // 而不是「账号列表里被点亮的那个」——两者可以不一样（实例可以单独绑账号）。
  const inst = (state.instances || []).find((i) => i.id === state.config.selectedInstance) || {};
  const wanted = inst.accountId || state.config.selectedAccount;
  let acc = state.accounts.find((a) => a.id === wanted);
  if (!acc) acc = state.accounts.find((a) => a.id === state.config.selectedAccount) || state.accounts[0];
  if (!acc) {
    toast('先去「用户」里建一个账号，皮肤要换到账号上');
    navigate('accounts');
    return;
  }
  openSkinLibrary({
    accountId: acc.id,
    accountName: acc.name,
    accountType: acc.type,
    variant: acc.variant || 'classic',
    currentPath: acc.skinPath || '',
    mode: state.config.skinlibView === '2d' ? '2d' : '3d',
    onApplied: async () => {
      try {
        const d = await W.bootstrap();
        state.accounts = d.accounts;
        state.config = d.config;
        if (state.page === 'accounts') navigate('accounts');
      } catch {}
    },
  });
}

function renderNav() {
  bindSideMenu();

  const nav = document.getElementById('nav');
  nav.innerHTML = '';
  for (const item of NAV) {
    const btn = capsule({
      label: item.label,
      icon: item.icon,
      selected: state.page === item.id,
      onClick: () => navigate(item.id),
    });
    btn.dataset.page = item.id;
    nav.appendChild(btn);
  }
}

export function navigate(page, data = null) {
  state.page = page;
  state.pageData = data;
  state.cleanups.forEach((fn) => { try { fn(); } catch {} });
  state.cleanups = [];
  renderNav();

  // 切页面时把还开着的弹窗一起收掉：以前看完诊断直接点「下载」，
  // 日志弹窗会一直盖在新页面上
  const mr = document.getElementById('modal-root');
  if (mr) { mr.classList.remove('on'); mr.innerHTML = ''; }

  const stage = document.getElementById('stage');
  stage.innerHTML = '';
  const fn = VIEWS[page] || VIEWS.start;
  const node = fn(data, { navigate, toast, cleanup: (f) => state.cleanups.push(f) });
  const next = (Array.isArray(node) ? node : [node]).filter(Boolean);
  for (const n of next) {
    stage.appendChild(n);
    // 新页面进场：淡入 + 轻微上滑。只动透明度和位移，不触发布局
    n.classList.add('stage-enter');
    const settle = () => n.classList.remove('stage-enter');
    n.addEventListener('animationend', settle, { once: true });
    // 动画事件在某些环境（掉帧、窗口失焦、无 GPU）里可能不派发，兜底摘掉，别让状态挂着
    setTimeout(settle, 420);
  }

  // 语言：新页面里的文字按当前语言补一遍（MutationObserver 也会兜底，这里先翻更稳）
  try { translateDom(stage); } catch {}

  // 玻璃是按元素挂的：换页面等于换了一批按钮，这里显式补一次
  // （只靠 MutationObserver 会漏：观察器回调被合并时，新冒出来的胶囊可能没等到下一次扫描）
  if (window.__aelGlass && window.__aelGlass.syncGlass) {
    requestAnimationFrame(() => window.__aelGlass.syncGlass());
  }
}

// 语言从繁体切回简体时没有「繁→简」表可查，靠整页重画恢复原文
window.addEventListener('ael:relanguage', () => {
  // 侧边栏是启动时画一次的，切回简体要自己重画；再看当前页
  try { renderNav(); } catch {}
  try { renderSideMenu(); } catch {}
  try { navigate(state.page, state.pageData); } catch {}
  try { translateDom(document.body); } catch {}
});

export async function refresh(field) {
  if (field === 'accounts') state.accounts = (await W.getConfig('accounts')) || [];
  if (field === 'instances') state.instances = await W.listInstances();
}

/* ---------------- 壁纸 ---------------- */

export function applyWallpaper() {
  const wp = state.config.wallpaper || { type: 'builtin', id: 1 };
  const box = document.getElementById('wallpaper');
  if (wp.type === 'custom' && wp.rel) {
    box.style.backgroundImage = `url("/media/${wp.rel}")`;
  } else {
    const item = state.wallpapers.find((w) => w.id === (wp.id || 1)) || state.wallpapers[0];
    box.style.backgroundImage = item ? `url("${item.url}")` : 'none';
  }
}

export async function setWallpaper(patch) {
  const wp = { ...(state.config.wallpaper || {}), ...patch };
  state.config.wallpaper = wp;
  await W.setConfig('wallpaper', wp);
  applyWallpaper();
}

/**
 * 界面样式：默认 / 液态玻璃（测试）。
 * 只是给 <html> 挂一个 data-ui，具体长什么样全在 style.css 里，
 * 这样切换时不用重建任何组件，按钮的 DOM 与事件都不受影响。
 */
export function applyUiStyle() {
  const mode = state.config && state.config.uiStyle === 'glass' ? 'glass' : 'default';
  document.documentElement.dataset.ui = mode;
  // 液态玻璃要额外挂一层 WebGL 渲染（见 js/glass/glass.js）。
  // 默认样式不引这份代码：动态 import，只有真选了玻璃才加载那 220KB。
  if (mode === 'glass') {
    import('./glass/glass.js')
      .then((m) => {
        // 加载是异步的：这几百毫秒里用户可能又点回「默认」了，别把玻璃装回去
        if (document.documentElement.dataset.ui !== 'glass') return;
        window.__aelGlass = m;
        m.installGlass();
      })
      .catch((e) => console.warn('[glass] 加载失败，保持 CSS 观感', e));
  } else {
    const g = window.__aelGlass;
    window.__aelGlass = null;
    if (g) { try { g.uninstallGlass(); } catch {} }
  }
}

export async function setUiStyle(v) {
  const mode = v === 'glass' ? 'glass' : 'default';
  state.config.uiStyle = mode;
  applyUiStyle();
  try { await W.setConfig('uiStyle', mode); } catch {}
  return mode;
}

/* ---------------- 启动 ---------------- */


/* 动画兜底：某些环境（远程桌面/关闭动画/GPU 受限）里 CSS 动画可能不推进，
   1.4s 后无条件把首屏文字与图标推到可见状态，避免开场白字一片黑 */
setTimeout(() => {
  document.querySelectorAll('.splash-logo, .splash-name, .splash-slogan').forEach((el) => {
    el.style.animation = 'none';
    el.style.opacity = '1';
    el.style.transform = 'none';
  });
}, 1400);

/* 开启动画：最少停留到动画播完，再做淡出 */
const SPLASH_MIN = 2100;
const splashStart = performance.now();
let splashHidden = false;
function hideSplash() {
  if (splashHidden) return;
  splashHidden = true;
  const box = document.getElementById('splash');
  if (!box) return;
  const left = Math.max(0, SPLASH_MIN - (performance.now() - splashStart));
  setTimeout(() => {
    box.classList.add('out');
    setTimeout(() => box.remove(), 600);
  }, left);
}

/* 初始化失败时的兜底界面：不留白屏 */
function showFatal(err) {
  const box = document.createElement('div');
  box.className = 'fatal';
  box.innerHTML = `
    <div class="fatal-card">
      <h2>启动器初始化失败</h2>
      <p class="fatal-msg"></p>
      <p class="fatal-hint">配置或 Java 环境读取出错时会出现这个提示。可以先点重试，如果一直失败，把下面的信息发给开发者。</p>
      <div class="fatal-actions">
        <button class="fatal-btn primary" id="fatalRetry">重试</button>
        <button class="fatal-btn" id="fatalClose">关闭程序</button>
      </div>
    </div>`;
  box.querySelector('.fatal-msg').textContent = (err && (err.message || String(err))) || '未知错误';
  document.body.appendChild(box);
  box.querySelector('#fatalRetry').onclick = () => location.reload();
  box.querySelector('#fatalClose').onclick = () => { try { W.close(); } catch {} };
}

async function boot() {
  let data;
  try {
    data = await W.bootstrap();
  } catch (e) {
    hideSplash();
    showFatal(e);
    document.title = 'AEL — 初始化失败';
    return;
  }
  Object.assign(state, {
    config: data.config,
    accounts: data.accounts,
    instances: data.instances,
    java: data.java,
    wallpapers: data.wallpapers,
    gameDir: data.gameDir,
    appVersion: data.version || '',
    appBuild: data.build || 0,
  });

  try {
    // 语言先定下来，再画界面：不然会先闪一屏简体再跳成英文
    initLang(state.config.language || 'zh-CN');
    applyWallpaper();
    applyUiStyle();
    renderNav();


    document.getElementById('btnMin').addEventListener('click', () => W.minimize());
    document.getElementById('btnClose').addEventListener('click', () => W.close());

    initDropZone();

    const initial = new URLSearchParams(location.search).get('page');
    navigate(initial && VIEWS[initial] ? initial : 'start');
  } catch (e) {
    // 界面渲染阶段的错误也要可见，不能停在半截白屏
    showFatal(e);
  }

  hideSplash();
}

/* ---------------- 从资源管理器拖文件进来 ---------------- */
// 文件路径不能直接在渲染进程拿（preload 用 webUtils.getPathForFile 取，经主进程转发），
// 这一层只管两件事：拖进来时给个明确的落点提示，松手后把路径交给导入流程。
function initDropZone() {
  const hint = document.createElement('div');
  hint.id = 'drop-hint';
  hint.innerHTML = '<div class="dh-box"><div class="dh-title">松手就导入整合包</div>'
    + '<div class="dh-sub">支持 .zip / .mrpack：CurseForge、Modrinth、MultiMC、普通 mods 压缩包都能认</div></div>';
  document.body.appendChild(hint);

  let depth = 0;
  const show = () => hint.classList.add('on');
  const hide = () => { depth = 0; hint.classList.remove('on'); };
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    depth++; show();
  });
  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    show();
  });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) hide(); });
  window.addEventListener('drop', () => hide());

  if (W.onDropFailed) {
    W.onDropFailed(() => {
      hide();
      toast('拖进来了，但读不到文件路径（Electron 版本太旧时会出现）。更新到 1.10 以后的包，或者用「导入整合包」按钮选文件', 6000);
    });
  }
  if (W.onFilesDropped) {
    W.onFilesDropped(async (paths) => {
      hide();
      const list = (paths || []).filter(Boolean);
      if (!list.length) return;
      const packs = list.filter((p) => /\.(zip|mrpack)$/i.test(p));
      if (!packs.length) {
        toast('只认整合包压缩包（.zip / .mrpack）。往实例里塞单个模组请用实例页的「导入文件」');
        return;
      }
      if (packs.length > 1) toast(`一次拖进来了 ${packs.length} 个包，先装第一个`);
      await importPackFlow(packs[0]);
    });
  }
}

window.addEventListener('DOMContentLoaded', boot);
