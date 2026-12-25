// AEL 主进程：窗口、本地资源服务、IPC、启动编排
const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const { spawn } = require('child_process');
const crypto = require('crypto');

const Store = require('./core/store');
const net = require('./core/net');
const clientid = require('./clientid');
const versions = require('./core/versions');
const installer = require('./core/install');
const modrinth = require('./core/modrinth');
const curseforge = require('./core/curseforge');
const setupWizard = require('./installer');
const remoteicon = require('./core/remoteicon');
const launcher = require('./core/launch');
const javaUtil = require('./core/java');
const javaauto = require('./core/javaauto');
const javart = require('./core/javaruntime');
const skinCore = require('./core/skin');
const loaders = require('./core/loaders');
const modpack = require('./core/modpack');
const LOADER_LABEL = loaders.LOADER_LABEL;
const auth = require('./core/auth');
const terracotta = require('./core/terracotta');
const linkdiag = require('./core/linkdiag');
const jarmeta = require('./core/jarmeta');
const inputFix = require('./core/input');
const skinpack = require('./core/skinpack');
const exportpack = require('./core/exportpack');
const uuidMigrate = require('./core/uuidmigrate');
const mediapath = require('./core/mediapath');
const appVersion = require('./core/version');
const human = require('./core/human');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');
const RENDERER = path.join(ROOT, 'renderer');

/* ---------------- 运行时目录重定向 ----------------
 * Electron 默认把 Cache / Code Cache / GPUCache / Dawn*Cache / Session Storage /
 * Local Storage / Crashpad 全塞进 %APPDATA%\Anvil Explorer Launcher。
 * 数据目录明明选在别的盘，C 盘还是长出一大片，玩家会直接判定「选的位置根本没生效」。
 *
 * 两条路分开处理：
 *   · 正常启动：userData 钉在数据目录下的 runtime\，一个文件都不留给 C 盘；
 *   · 安装/卸载向导：现在还不该碰任何数据目录（装都没装完），扔到系统临时目录里，
 *     窗口一关就删。绝不能像上一版那样在安装包旁边建 AnvilExplorerData。
 * %APPDATA%\Anvil Explorer Launcher\installed.json 这个标记要留着，卸载时靠它找数据。
 */
const WIZ_TMP = path.join(os.tmpdir(), `ael-wizard-${process.pid}`);

/** 当前这次是不是 %TEMP% 里那份卸载副本；是的话安装目录要从命令行拿 */
const UNINST_COPY = process.argv.includes('--uninstall-copy');
function isWinLike() { return process.platform === 'win32'; }
function underTemp(p) {
  try { return path.resolve(p).toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase()); } catch { return false; }
}
/** 从 argv 里取 "--key value" */
function argValue(key) {
  const i = process.argv.indexOf(key);
  return i >= 0 ? process.argv[i + 1] : null;
}
const UNINST_DIR = argValue('--uninstall-dir');
const UNINST_DATA = argValue('--uninstall-data');

/** 拉起装好的启动器前必须洗掉的环境变量：
 *  继承来的 PORTABLE_* 会让它以为自己是便携版（数据落回安装包文件夹，甚至再进一次向导） */
function cleanEnvForLaunch() {
  const env = { ...process.env };
  for (const k of ['PORTABLE_EXECUTABLE_FILE', 'PORTABLE_EXECUTABLE_DIR', 'ELECTRON_RUN_AS_NODE']) delete env[k];
  return env;
}

function earlyBaseDir() {
  try { return path.dirname(process.execPath); } catch { return process.cwd(); }
}

function earlyDataRoot() {
  try {
    const mark = setupWizard.installedInfo();
    if (mark) return mark.dataRoot || path.join(setupWizard.appDataHome(), 'data');
  } catch {}
  return path.join(earlyBaseDir(), 'AnvilExplorerData');
}

/** 把 Electron 自己的东西挪走；挪不动就算了，但不能因此连主窗口都起不来 */
function pinRuntime(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  app.setPath('userData', dir);
  try { app.setPath('sessionData', dir); } catch {}
  try { app.setPath('crashDumps', path.join(dir, 'crashes')); } catch {}
}

const IS_WIZARD = (() => {
  try {
    const argv0 = process.argv.slice(1);
    if (argv0.some((a) => a === '--setup' || a === '--uninstall')) return true;
    const portable = process.env.PORTABLE_EXECUTABLE_FILE || '';
    return /setup/i.test(path.basename(portable));
  } catch { return false; }
})();

try {
  pinRuntime(IS_WIZARD ? WIZ_TMP : path.join(earlyDataRoot(), 'runtime'));
} catch (e) {
  console.log('[ael] 运行时目录重定向失败：' + (e && e.message ? e.message : e));
}

/** 旧版本把 Chromium 的缓存摊在了 %APPDATA%\Anvil Explorer Launcher 里。
 *  现在不用那儿了，顺手清一次，别让玩家自己去删。installed.json 和 data 留着。 */
const CHROMIUM_JUNK = [
  'blob_storage', 'Cache', 'Code Cache', 'DawnGraphiteCache', 'DawnWebGPUCache',
  'Dictionaries', 'GPUCache', 'GrShaderCache', 'GraphiteDawnCache', 'Local Storage',
  'Network', 'Session Storage', 'Shared Dictionary', 'ShaderCache', 'Crashpad',
  'crashes', 'logs', 'Local State', 'Preferences', 'Preferences.bak',
  'SingletonLock', 'SingletonCookie', 'SingletonSocket',
];

function cleanLegacyChromium() {
  try {
    const home = setupWizard.appDataHome();
    if (path.resolve(home) === path.resolve(app.getPath('userData'))) return;
    let removed = 0;
    for (const name of CHROMIUM_JUNK) {
      const p = path.join(home, name);
      if (!fs.existsSync(p)) continue;
      try { fs.rmSync(p, { recursive: true, force: true }); removed++; } catch {}
    }
    if (removed) console.log(`[ael] 清掉旧运行时残留 ${removed} 项：${home}`);
  } catch {}
}

// 所有 IPC 抛出去的错误统一翻成人话：界面上再也不会直接冒出 HTTP 404 / ENOTFOUND 这种字眼。
// 这里包一层比在 100 多个 handler 里逐个改安全，也不影响日志里的原始错误。
const rawHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) => rawHandle(channel, async (event, ...args) => {
  try {
    return await fn(event, ...args);
  } catch (err) {
    const raw = (err && err.message) || String(err);
    const said = human.humanize(raw);
    const wrapped = new Error(said);
    wrapped.raw = raw;
    throw wrapped;
  }
});

let win = null;
let store = null;
let httpServer = null;

// 启动状态：渲染层靠它决定按钮长什么样。
// launching = 已经点了、进程还没出来；running = 游戏窗口已经出来了；idle = 没有游戏在跑
let launchState = { state: 'idle' };
function publishLaunchState(next) {
  launchState = { since: Date.now(), ...next };
  try { if (win && !win.isDestroyed()) win.webContents.send('launch:state', launchState); } catch {}
}

/* ---------------- 配置 ---------------- */

// 旧版的 userData 就是 %APPDATA%\Anvil Explorer Launcher（config、minecraft 全在里面）。
// 现在 userData 被重定向到数据目录下的 runtime，这个函数要返回「老的真正位置」，
// 设置页的「从旧位置迁移」和卸载清单都指着它。
function legacyRoot() { return setupWizard.appDataHome(); }

/** 软件本体所在目录：便携版必须用 PORTABLE_EXECUTABLE_DIR，否则 exe 在 %TEMP% 里会被清掉 */
function appBaseDir() {
  // 只用 exe 自己的目录。便携版已经不再发行，PORTABLE_EXECUTABLE_DIR 现在只可能
  // 出现在安装包的自解压过程里（那是向导模式，走不到这条），再信它只会在安装包
  // 旁边又长出一个 AnvilExplorerData。
  try { return path.dirname(app.getPath('exe')); } catch { return process.cwd(); }
}

/** 默认数据目录：软件本体所在目录旁边的 AnvilExplorerData，不再一股脑塞 C 盘 AppData */
function defaultRoot() {
  // 安装版例外：程序在 Program Files / LocalAppData\Programs 里，数据放 %APPDATA%，
  // 这样「删程序目录」不会顺手把存档带走，卸载才有「保留数据」这个选项
  try {
    // installedInfo 会先看 exe 旁的 install.json，再看 %APPDATA%\installed.json 的副本：
    // 标记被杀软或手滑删掉时，仍然认得自己是安装版，数据不会掉回安装目录里。
    const mark = setupWizard.installedInfo ? setupWizard.installedInfo() : setupWizard.installedMark();
    if (mark) {
      const d = mark.dataRoot || path.join(setupWizard.appDataHome(), 'data');
      fs.mkdirSync(d, { recursive: true });
      fs.accessSync(d, fs.constants.W_OK);
      // 自愈：exe 旁边的标记不见了就补一份，省得每次都要去 %APPDATA% 对账
      try {
        const local = path.join(setupWizard.exeDir(), setupWizard.MARK);
        if (!fs.existsSync(local)) fs.writeFileSync(local, JSON.stringify(mark, null, 2), 'utf8');
      } catch {}
      return d;
    }
  } catch {}
  try {
    const d = path.join(appBaseDir(), 'AnvilExplorerData');
    fs.mkdirSync(d, { recursive: true });
    fs.accessSync(d, fs.constants.W_OK);
    return d;
  } catch {
    return legacyRoot();
  }
}

function hasGameData(dir) {
  try {
    return fs.existsSync(path.join(dir, 'minecraft')) || fs.existsSync(path.join(dir, 'java'));
  } catch { return false; }
}

function dirSize(dir) {
  let total = 0;
  const walk = (p) => {
    let st;
    try { st = fs.statSync(p); } catch { return; }
    if (st.isDirectory()) {
      let list = [];
      try { list = fs.readdirSync(p); } catch { return; }
      for (const f of list) walk(path.join(p, f));
    } else total += st.size;
  };
  walk(dir);
  return total;
}

function userRoot() {
  // 注意：此时 store 可能还没建（store 自己就存在这个目录下），不能直接 store.get
  let custom = null;
  try { custom = store && store.get ? store.get('dataRoot') : null; } catch { custom = null; }
  if (custom) return custom;
  // 安装版：向导里选的数据目录说了算。老版本在 %APPDATA%\Anvil Explorer Launcher 里
  // 留过 minecraft/java，不能因为「那儿有数据」就把新装的数据又搬回 C 盘。
  try {
    const mark = setupWizard.installedInfo ? setupWizard.installedInfo() : null;
    if (mark && mark.dataRoot) {
      const d = mark.dataRoot;
      fs.mkdirSync(d, { recursive: true });
      return d;
    }
  } catch {}
  const def = defaultRoot();
  // 便携版老用户的数据还在 AppData：先继续用着，设置里给一键迁移，别让人以为存档丢了
  if (def !== legacyRoot() && !hasGameData(def) && hasGameData(legacyRoot())) return legacyRoot();
  return def;
}

const DEFAULTS = {
  window: { width: 1180, height: 760 },
  gameDir: '',
  wallpaper: { type: 'builtin', id: 1, custom: '', rel: '' },
  javaPath: '',
  maxMemory: 4096,
  versionIsolation: true,
  msClientId: '',
  curseforgeKey: '',
  accounts: [],
  importedJava: [],
  selectedAccount: '',
  instances: [],
  selectedInstance: '',
};

/* ---------------- 本地资源服务 ---------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function startHttpServer() {
  return new Promise((resolve) => {
    httpServer = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      let filePath = decodeURIComponent(url.pathname);

      const roots = { '/assets': ASSETS, '/media': path.join(userRoot(), 'media') };
      let base = RENDERER;
      for (const [prefix, dir] of Object.entries(roots)) {
        if (filePath.startsWith(prefix)) {
          base = dir;
          filePath = filePath.slice(prefix.length);
        }
      }
      if (!filePath || filePath === '/') filePath = '/index.html';

      const full = path.normalize(path.join(base, filePath));
      if (!full.startsWith(base)) { res.writeHead(403); return res.end(); }

      fs.readFile(full, (err, data) => {
        if (err) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' });
        res.end(data);
      });
    });
    httpServer.listen(0, '127.0.0.1', () => resolve(httpServer.address().port));
  });
}

/* ---------------- 工具 ---------------- */

function gameDir() {
  remoteicon.init(path.join(userRoot(), 'cache', 'modicons.json'));
  return store.get('gameDir') || path.join(userRoot(), 'minecraft');
}

/** 每个实例自己的目录，模组 / 资源包 / 光影 / 存档都放这里 */
function instanceDir(id) {
  return path.join(gameDir(), 'versions', id || store.get('selectedInstance') || '');
}

/** 整合包导入出来的实例：永远用独立游戏目录，否则模组/配置会被写到游戏不会读的地方 */
function isModpackInstance(id) {
  if (!id) return false;
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(instanceDir(id), 'ael.json'), 'utf8'));
    return !!meta.modpack;
  } catch { return false; }
}


/** 市场下载记录：文件 → 项目封面/名称，jar 内没有图时用它（FCL 也是这么做的） */
function marketMetaFile(instanceId) {
  return path.join(contentDir(instanceId), 'ael-content.json');
}
function readMarketMeta(instanceId) {
  try { return JSON.parse(fs.readFileSync(marketMetaFile(instanceId), 'utf8')); } catch { return {}; }
}
function writeMarketMeta(instanceId, fileName, patch) {
  const all = readMarketMeta(instanceId);
  all[fileName] = { ...(all[fileName] || {}), ...patch };
  try { fs.writeFileSync(marketMetaFile(instanceId), JSON.stringify(all, null, 2)); } catch {}
}
function forgetMarketMeta(instanceId, fileName) {
  const all = readMarketMeta(instanceId);
  if (all[fileName]) { delete all[fileName]; try { fs.writeFileSync(marketMetaFile(instanceId), JSON.stringify(all, null, 2)); } catch {} }
}

function contentDir(instanceId) {
  const id = instanceId || store.get('selectedInstance');
  if (!id) throw new Error('先选一个实例，内容要装到具体实例里');
  // 关掉版本隔离时游戏读的是全局 gameDir，内容也必须落在这里，否则装了不生效；
  // 整合包实例例外——它启动时 gameDirectory 就是自己的目录
  return (store.get('versionIsolation') || isModpackInstance(id)) ? instanceDir(id) : gameDir();
}

/**
 * 离线 UUID = Java 的 UUID.nameUUIDFromBytes("OfflinePlayer:<name>".getBytes(UTF_8))
 * MD5 之后还要改两个字节，否则和 HMCL / PCL / 原版服务端算出来的不是同一个：
 *   b[6] = (b[6] & 0x0f) | 0x30  —— 版本号 v3
 *   b[8] = (b[8] & 0x3f) | 0x80  —— IETF 变体 10xx
 * 少了这一步，同一个存档里的 playerdata/<uuid>.dat 就对不上，
 * 换启动器打开会变成“新玩家”，背包、坐标、成就全没了。
 */
function offlineUuid(name) {
  const b = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  b[6] = (b[6] & 0x0f) | 0x30;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}

function toDataUrl(file) {
  if (!file || !fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

function writeMedia(kind, srcPath) {
  const dir = path.join(userRoot(), 'media', kind);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${Date.now()}-${path.basename(srcPath)}`;
  const dest = path.join(dir, name);
  fs.copyFileSync(srcPath, dest);
  return dest;
}

// 实例的 mods 目录：命名空间跟着内容安装走（版本隔离 / 整合包实例各自独立），
// 不然「N 个模组」永远数到 0
function instanceModsDir(id) {
  const base = (store.get('versionIsolation') || isModpackInstance(id)) ? instanceDir(id) : gameDir();
  return path.join(base, 'mods');
}

function countMods(id) {
  try {
    return fs.readdirSync(instanceModsDir(id))
      .filter((f) => /\.jar(\.disabled)?$/i.test(f) && !f.startsWith('.'))
      .length;
  } catch { return 0; }
}

function readInstances() {
  const dir = gameDir();
  const out = [];
  try {
    for (const name of fs.readdirSync(path.join(dir, 'versions'))) {
      const metaPath = path.join(dir, 'versions', name, 'ael.json');
      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          // ael.json 里没有 modCount 这个字段，以前没人写，界面就一直显示 0；
          // 现在每次读实例时直接数磁盘上的 jar
          out.push({ id: name, ...meta, modCount: countMods(name) });
        } catch {}
      }
    }
  } catch {}
  return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

// ---- 凭据加密 ----------------------------------------------------------
// accessToken / refreshToken 原来在 config.json 里是明文，谁拿到这个文件谁就是这个号。
// Electron 自带 safeStorage：Windows 走 DPAPI（跟着当前用户账户），macOS 走 Keychain。
// 落盘时加密成 "enc:v1:<base64>"，读盘时解回明文；系统不支持时退回明文，至少不炸。
const SECRET_FIELDS = ['accessToken', 'refreshToken'];
const ENC_PREFIX = 'enc:v1:';

function secretAvailable() {
  try { return safeStorage.isEncryptionAvailable(); } catch { return false; }
}

function sealSecret(v) {
  if (!v || typeof v !== 'string' || v.startsWith(ENC_PREFIX)) return v;
  if (!secretAvailable()) return v;
  try { return ENC_PREFIX + safeStorage.encryptString(v).toString('base64'); } catch { return v; }
}

function openSecret(v) {
  if (typeof v !== 'string' || !v.startsWith(ENC_PREFIX)) return v;
  try { return safeStorage.decryptString(Buffer.from(v.slice(ENC_PREFIX.length), 'base64')); } catch { return ''; }
}

/** 写盘用：把凭据字段加密后存 */
function saveAccounts(list) {
  const safe = (list || []).map((a) => {
    const o = { ...a };
    for (const k of Object.keys(o)) if (k.startsWith('_')) delete o[k];
    for (const f of SECRET_FIELDS) if (o[f]) o[f] = sealSecret(String(o[f]));
    return o;
  });
  store.set('accounts', safe);
  return list;
}

/**
 * 内存里用的账号永远带明文 token。
 * 密文解不开（换了 Windows 用户 / 从别的电脑拷了配置，DPAPI 的密钥跟着用户走）时，
 * 打一个 _locked 标记 —— 不然 token 变空串，报出去就是「微软登录已失效」，
 * 玩家会以为号被封了。调用方看到 _locked 要报「凭据在本机解不开，请重新登录」。
 */
function accounts() {
  return (store.get('accounts', []) || []).map((a) => {
    const o = { ...a };
    for (const f of SECRET_FIELDS) {
      if (!o[f]) continue;
      const raw = String(o[f]);
      const plain = openSecret(raw);
      if (plain === '' && raw.startsWith(ENC_PREFIX)) o._locked = true;
      o[f] = plain;
    }
    o._skinBundled = isBundledSkinPath(o.skinPath);
    return o;
  });
}

/** 是不是启动器自带的默认皮肤（判定见 core/mediapath.js） */
function isBundledSkinPath(p) {
  return mediapath.isBundled(p, ASSETS);
}

const LOCKED_MSG = '这个账号的登录凭据在本机解不开（通常是换了 Windows 用户，或从别的电脑拷了配置），请重新登录一次';

/**
 * 用户选的皮肤/披风可能在任何地方（下载目录、临时目录）。
 * 直接把这个绝对路径记进 config.json，过几天文件被清理，皮肤就静默失效了。
 * 所以凡是外部文件，一律复制进 <数据目录>/media/skins，只记这份。
 */
/**
 * 启动时整理一遍账号的皮肤/披风路径：
 * - 文件还在、但放在数据目录外面（下载目录、/tmp 之类）→ 复制进 media/，以后就稳了
 * - 文件已经没了 → 保留原路径不动，界面会标红「皮肤文件缺失」，让玩家自己重选
 *   （这里不能顺手改成默认皮肤，那才是真正的静默失效）
 * @returns {number} 收编了多少个文件
 */
function normalizeMediaPaths() {
  const list = accounts();
  let fixed = 0;
  for (const a of list) {
    for (const [field, kind, tag] of [['skinPath', 'skins', 'skin'], ['capePath', 'capes', 'cape']]) {
      const p = a[field];
      if (!p || !fs.existsSync(p)) continue;
      // 启动器自带的默认皮肤本来就该留在包里，复制出来反而会被当成“用户自选皮肤”
      if (isBundledSkinPath(p)) continue;
      let inside = false;
      try { inside = path.resolve(p).toLowerCase().startsWith(path.resolve(path.join(userRoot(), 'media', kind)).toLowerCase() + path.sep); } catch {}
      if (inside) continue;
      const dest = adoptFile(p, kind, `${tag}-${String(a.id || a.name || 'acc').slice(0, 16)}${path.extname(p) || '.png'}`);
      if (dest && dest !== p) { a[field] = dest; fixed++; }
    }
  }
  if (fixed) saveAccounts(list);
  return fixed;
}

/**
 * 皮肤库目录：<数据目录>/media/skinlib。
 * 放 media/ 下面是为了让渲染层能直接用 /media/skinlib/xxx.png 当图片地址，
 * 不用为每个缩略图走一次 IPC 转 dataURL。
 */
function skinlibDir() {
  return path.join(userRoot(), 'media', 'skinlib');
}

/** 皮肤尺寸校验：宽必须是 64 的倍数，高等于宽（现代）或宽的一半（64×32 老皮肤） */
function skinSizeOk(file) {
  try {
    const img = nativeImage.createFromPath(file);
    const { width, height } = img.getSize();
    if (!width || !height || width % 64 !== 0) return false;
    return height === width || height === width / 2 || width === height * 2;
  } catch { return false; }
}

/** 文件名即身份：去掉路径非法字符，统一补 .png */
function safeSkinName(name) {
  const base = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\.(png|jpe?g)$/i, '')
    .trim()
    .slice(0, 40) || '皮肤';
  return `${base}.png`;
}

/** 内置皮肤的名字表（assets/skins 里那几张），用来给库里的卡片打「内置」标 */
function builtinSkinFiles() {
  try {
    return fs.readdirSync(path.join(ASSETS, 'skins')).filter((f) => /\.png$/i.test(f));
  } catch { return []; }
}

/** 这张库里的图和内置的某张图字节一致吗（同名不算数，得内容一样） */
function sameBytes(a, b) {
  try {
    const A = fs.readFileSync(a), B = fs.readFileSync(b);
    return A.length === B.length && A.equals(B);
  } catch { return false; }
}

/**
 * 在库里按「不分大小写」找同名文件。
 * Windows 是大小写不敏感的，同名的 Steve.png / steve.png 会撞在一起；
 * 以前这里直接 fs.existsSync，于是会多存一份、库里出现两个 steve。
 */
function skinlibFind(dir, file) {
  const want = file.toLowerCase();
  try {
    return fs.readdirSync(dir).find((f) => f.toLowerCase() === want) || null;
  } catch { return null; }
}

/** 每张皮肤的额外设置（目前只有粗细手臂）：<库目录>/_meta.json */
function skinlibMetaFile() { return path.join(skinlibDir(), '_meta.json'); }
function readSkinlibMeta() {
  try { return JSON.parse(fs.readFileSync(skinlibMetaFile(), 'utf8')) || {}; } catch { return {}; }
}
function writeSkinlibMeta(meta) {
  try { fs.mkdirSync(skinlibDir(), { recursive: true }); fs.writeFileSync(skinlibMetaFile(), JSON.stringify(meta, null, 2)); } catch {}
}

function skinlibList() {
  const dir = skinlibDir();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /\.(png|jpe?g)$/i.test(f)); } catch { return []; }
  files.sort((a, b) => a.localeCompare(b, 'zh'));
  const builtinDir = path.join(ASSETS, 'skins');
  const meta = readSkinlibMeta();
  // 同一个名字（不分大小写）只留一张；有多份时优先留跟内置皮肤文件完全同名的那个
  const builtinFiles = new Set();
  try {
    for (const f of fs.readdirSync(path.join(ASSETS, 'skins'))) builtinFiles.add(f);
  } catch {}
  const groups = new Map();
  for (const f of files) {
    const key = f.replace(/\.(png|jpe?g)$/i, '').toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const kept = [...groups.values()].map((g) => g.find((f) => builtinFiles.has(f)) || g[0]);
  return kept.map((f) => {
    const full = path.join(dir, f);
    const name = f.replace(/\.(png|jpe?g)$/i, '');
    let mtime = 0;
    try { mtime = fs.statSync(full).mtimeMs; } catch {}
    return {
      file: f,
      name,
      url: `/media/skinlib/${encodeURIComponent(f)}`,
      path: full,
      mtime,
      // 跟内置那张图字节一致才算「内置」，玩家自己传一张同名的不会被误标
      builtin: builtinSkinFiles()
        .filter((bf) => bf.replace(/\.png$/i, '').toLowerCase() === name.toLowerCase())
        .some((bf) => sameBytes(full, path.join(builtinDir, bf))),
      // true/false = 玩家在库里手动定过；null = 交给渲染层看贴图自己判断
      slim: meta[f] && typeof meta[f].slim === 'boolean'
        ? meta[f].slim
        : (name.toLowerCase() === 'alex' ? true : null),   // 内置 Alex 就是细手臂模型
    };
  });
}

function adoptFile(src, kind = 'skins', preferName = '') {
  if (!src || !fs.existsSync(src)) return src;
  const base = path.join(userRoot(), 'media', kind);
  try { if (path.resolve(path.dirname(src)) === path.resolve(base)) return src; } catch {}
  try {
    fs.mkdirSync(base, { recursive: true });
    const dest = path.join(base, preferName || `${Date.now()}-${path.basename(src)}`);
    if (path.resolve(src) !== path.resolve(dest)) fs.copyFileSync(src, dest);
    return dest;
  } catch { return src; }
}

/**
 * 读取皮肤并规范化成原版客户端认的尺寸。
 * 高清皮肤（128×128 等）原版会直接忽略，皮肤看起来就“没生效”；
 * 这里缩到 64×64（64×32 的老皮肤保持原样）
 */
function skinPng(file) {
  if (!file || !fs.existsSync(file)) return null;
  try {
    const img = nativeImage.createFromPath(file);
    const sz = img.getSize();
    if (sz.width && sz.width !== 64 && sz.width % 64 === 0) {
      const h = sz.height === sz.width / 2 ? 32 : 64;
      const out = img.resize({ width: 64, height: h, quality: 'best' }).toPNG();
      if (out && out.length) return out;
    }
  } catch {}
  try { return fs.readFileSync(file); } catch { return null; }
}

function pngDims(buf) {
  try {
    if (buf && buf.length > 24 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    }
  } catch {}
  return null;
}

function normalizeSkinFile(acc) {
  if (!acc || !acc.skinPath || !fs.existsSync(acc.skinPath)) return null;
  let raw;
  try { raw = fs.readFileSync(acc.skinPath); } catch { return null; }
  const d = pngDims(raw);
  if (!d || d.w === 64) return raw; // 已经是标准尺寸，别重复编码

  const shrunk = skinPng(acc.skinPath);
  const sd = pngDims(shrunk);
  if (!sd || sd.w !== 64) return raw; // 压缩失败就原样送，至少不比现在更差

  try {
    const dir = path.join(userRoot(), 'skins');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `skin-${String(acc.uuid || acc.id).slice(0, 12)}-${Date.now()}.png`);
    fs.writeFileSync(file, shrunk);
    const list = accounts();
    const idx = list.findIndex((a) => a.id === acc.id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], skinPath: file };
      saveAccounts(list);
    }
  } catch {}
  return shrunk;
}

/* ---------------- 任务取消 ---------------- */

// 每个长任务（装原版 / 装加载器 / 导入整合包 / 导出）都有自己的 AbortController，
// 界面上点「取消」就是这个 map 里的 abort()：下载中的请求会立刻断，
// Forge installer 那种子进程会被 kill 掉。
const taskAborts = new Map();

/**
 * 安装互斥：原版、加载器、整合包三件事会往同一个 gameDir 里写文件，
 * 同时跑两个会互相覆盖（表现就是报一堆看不懂的错）。
 * 后来的直接拒绝，并告诉用户当前在装什么、怎么取消。
 */
let installing = null;
function beginInstall(label) {
  if (installing) throw new Error(`正在安装「${installing}」，等它装完再来（右下角进度浮窗里可以取消）`);
  installing = label;
  let released = false;
  return () => { if (!released) { released = true; if (installing === label) installing = null; } };
}

function taskSignal(id) {
  const key = String(id || 'task');
  const old = taskAborts.get(key);
  if (old) old.abort();
  const ac = new AbortController();
  taskAborts.set(key, ac);
  return {
    signal: ac.signal,
    done: () => { if (taskAborts.get(key) === ac) taskAborts.delete(key); },
  };
}

/* ---------------- IPC ---------------- */

function registerIpc() {
  ipcMain.handle('task:cancel', async (e, id) => {
    const key = String(id || '');
    const ac = taskAborts.get(key);
    if (ac) { ac.abort(); return true; }
    // 点了取消但还没走到真正下载那一步时（比如「安装」按钮先等在准备 Java），
    // 这个 key 根本还没登记，直接返回 false 会让界面弹出「任务已经结束」，
    // 而底下该下的东西照样在下 —— 所以只有一个任务在跑时就把它停掉。
    // 找不到这个 key 就把它手上还在跑的统统停掉：玩家点的是「取消」，
    // 宁可多停一个，也不要出现「按了取消、底下还在下」。
    for (const ac of taskAborts.values()) { try { ac.abort(); } catch {} }
    // 取消之后这道闸必须立刻放开：有些环节卡在不受 signal 管的地方，
    // 它的 finally 迟迟不跑，beginInstall 的「正在安装…」就会把后面
    // 每一次下载都挡住（玩家看到的就是「点什么都被取消」）。
    installing = null;
    return true;
  });

  // Java 探测要认得启动器自己的运行时目录（内置解压/自动安装都放这儿）
  javaUtil.setRuntimeRoots(() => [path.join(userRoot(), 'java')]);
  ipcMain.handle('app:bootstrap', async () => {
    const wallpapers = fs.readdirSync(ASSETS + '/wallpapers')
      .filter((f) => /\.(png|jpg|jpeg)$/i.test(f))
      .sort()
      .map((f, i) => ({ id: i + 1, url: `/assets/wallpapers/${f}` }));
    const ver = appVersion.read(ROOT);
    return {
      version: ver.version,
      build: ver.build,
      license: 'AGPL-3.0-only',
      config: (() => {
        const c = { ...store.get() };
        delete c.accounts;
        const r = msClientRes();
        return {
          ...c,
          msClientId: r.id,
          msClientIdSource: r.source,
          msIdMode: r.mode,
          msBuiltinIds: clientid.builtinList(),
          msChain: r.chain || [],
          msGood: r.good || null,
          msGoodTtl: clientid.GOOD_TTL,
        };
      })(),
      wallpapers,
      accounts: accounts(),
      instances: readInstances(),
      java: await javaUtil.detect(),
      gameDir: gameDir(),
      msClientId: msClientRes().id,
      msClientIdSource: msClientRes().source,
      msIdMode: msClientRes().mode,
      msBuiltinIds: clientid.builtinList(),
      msChain: msClientRes().chain || [],
      msGood: msClientRes().good || null,
      msGoodTtl: clientid.GOOD_TTL,
      terracotta: { ready: false, attribution: terracotta.ATTR },
      versions: { release: [], snapshot: [], old: [] },
    };
  });

  ipcMain.on('window:minimize', () => win && win.minimize());
  ipcMain.on('window:close', () => win && win.close());

  ipcMain.handle('config:set', (e, key, value) => { store.set(key, value); return store.get(key); });
  ipcMain.handle('config:get', (e, key) => store.get(key));

  ipcMain.handle('dialog:pickImage', async (e, kind) => {
    const r = await dialog.showOpenDialog(win, {
      title: kind === 'skin' ? '选择皮肤图片' : kind === 'cape' ? '选择披风图片' : '选择壁纸',
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    if (kind === 'wallpaper') {
      const saved = writeMedia('wallpapers', src);
      const rel = path.relative(path.join(userRoot(), 'media'), saved).split(path.sep).join('/');
      return { path: saved, rel };
    }
    const saved = writeMedia(kind, src);
    return { path: saved, dataUrl: toDataUrl(saved) };
  });

  // 也接受渲染层拿到的 web 路径（/assets/...、/media/...），换成真实文件路径再读
  ipcMain.handle('media:dataUrl', (e, p) => {
    let file = String(p || '');
    if (file.startsWith('/assets/')) file = path.join(ASSETS, file.slice(7));
    else if (file.startsWith('/media/')) file = path.join(userRoot(), 'media', file.slice(6));
    return toDataUrl(file);
  });

  /* ---------------- 皮肤库 ---------------- */
  // 皮肤库 = <数据目录>/media/skinlib 里的一堆图。文件名就是身份，同名不会多存一份。
  ipcMain.handle('skinlib:list', () => skinlibList());

  ipcMain.handle('skinlib:add', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择皮肤图片（可多选）',
      filters: [{ name: '皮肤', extensions: ['png', 'jpg', 'jpeg'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (r.canceled || !r.filePaths.length) return null;
    const dir = skinlibDir();
    fs.mkdirSync(dir, { recursive: true });
    const added = [], skipped = [], invalid = [];
    for (const src of r.filePaths) {
      const file = safeSkinName(path.basename(src, path.extname(src)));
      const dest = path.join(dir, file);
      if (skinlibFind(dir, file)) { skipped.push(file); continue; }
      if (!skinSizeOk(src)) { invalid.push(path.basename(src)); continue; }
      try { fs.copyFileSync(src, dest); added.push(file); } catch { invalid.push(path.basename(src)); }
    }
    return { added, skipped, invalid };
  });

  // 手动指定某张皮肤是细手臂还是粗手臂（贴图上看不出来的皮肤就靠它）
  ipcMain.handle('skinlib:setSlim', (e, { file, slim } = {}) => {
    if (!file) return false;
    const meta = readSkinlibMeta();
    meta[file] = { ...(meta[file] || {}), slim: !!slim };
    writeSkinlibMeta(meta);
    return true;
  });

  // 把一张皮肤收进库（账号页上传皮肤后调用，这样「换过的皮肤」才有历史）
  ipcMain.handle('skinlib:adopt', (e, { src, name, slim } = {}) => {
    if (!src || !fs.existsSync(src)) return null;
    const dir = skinlibDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = safeSkinName(name || path.basename(src, path.extname(src)));
    const dest = path.join(dir, file);
    const existing = skinlibFind(dir, file);
    if (existing) {
      // 已经有一份了：不重复存，但玩家这次选的手臂模型要记住，不然库里还是按旧的画
      if (typeof slim === 'boolean') {
        const meta = readSkinlibMeta();
        meta[existing] = { ...(meta[existing] || {}), slim };
        writeSkinlibMeta(meta);
      }
      return { exists: true, file: existing };
    }
    if (!skinSizeOk(src)) return { invalid: true, file };
    try { fs.copyFileSync(src, dest); } catch { return null; }
    // 从账号页传进来的皮肤知道账号是粗手臂还是细手臂，直接记下来，省得再靠贴图猜
    if (typeof slim === 'boolean') {
      const meta = readSkinlibMeta();
      meta[file] = { ...(meta[file] || {}), slim };
      writeSkinlibMeta(meta);
    }
    return { exists: false, file };
  });

  // 账号
  ipcMain.handle('accounts:addOffline', (e, name) => {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('请输入昵称');
    if (clean.length > 16) throw new Error('昵称不能超过 16 个字符');
    const list = accounts();
    if (list.some((a) => a.name.toLowerCase() === clean.toLowerCase())) throw new Error('该昵称已存在');
    const acc = {
      id: crypto.randomUUID(),
      type: 'offline',
      name: clean,
      uuid: offlineUuid(clean),
      skinPath: path.join(ASSETS, 'skins', 'steve.png'),
      variant: 'classic',
      capePath: '',
      createdAt: Date.now(),
    };
    list.push(acc);
    saveAccounts(list);
    if (!store.get('selectedAccount')) store.set('selectedAccount', acc.id);
    return acc;
  });

  ipcMain.handle('accounts:remove', (e, id) => {
    const list = accounts().filter((a) => a.id !== id);
    saveAccounts(list);
    if (store.get('selectedAccount') === id) store.set('selectedAccount', list[0] ? list[0].id : '');
    return list;
  });

  ipcMain.handle('accounts:select', (e, id) => { store.set('selectedAccount', id); return id; });

  // 把上传/缩放后的皮肤存成启动器自己的文件（原版只认 64×64，前端会先缩再存）
  ipcMain.handle('skin:save', (e, dataUrl) => {
    const b64 = String(dataUrl || '').split(',')[1] || '';
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) throw new Error('皮肤数据为空');
    const dir = path.join(userRoot(), 'skins');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `skin-${Date.now()}.png`);
    // 统一压到原版认的尺寸（64×64 / 64×32），高清图原版会直接当没有皮肤
    let out = buf;
    try {
      const img = nativeImage.createFromBuffer(buf);
      const sz = img.getSize();
      if (sz.width && sz.width % 64 === 0 && sz.width !== 64) {
        const h = sz.height === sz.width / 2 ? 32 : 64;
        const png = img.resize({ width: 64, height: h, quality: 'best' }).toPNG();
        if (png && png.length) out = png;
      }
    } catch {}
    fs.writeFileSync(file, out);
    return { path: file };
  });

  ipcMain.handle('accounts:update', (e, id, patch) => {
    const acc = accounts().find((a) => a.id === id);
    if (!acc) throw new Error('找不到这个账号');
    // 白名单：type / id / accessToken / refreshToken / clientId / xuid 一律不接受，
    // 否则一次误传就能把离线账号「变成」正版账号，或者把正版参数拼到离线账号上
    const ALLOWED = ['name', 'skinPath', 'capePath', 'variant', 'skinSource'];
    const p = {};
    for (const k of ALLOWED) if (patch && patch[k] !== undefined) p[k] = patch[k];
    if (p.variant !== undefined) p.variant = p.variant === 'slim' ? 'slim' : 'classic';
    if (p.name !== undefined) {
      const n = String(p.name || '').trim();
      if (!n) throw new Error('昵称不能为空');
      if (n.length > 16) throw new Error('昵称不能超过 16 个字符');
      p.name = n;
    }
    // 正版账号的皮肤和模型必须走上传：只改本地 skinPath 会让启动器显示的和游戏里不一致
    if (acc.type === 'microsoft' && (p.skinPath !== undefined || p.variant !== undefined)) {
      throw new Error('正版账号换皮肤要上传到账号（游戏里才生效），请用「上传皮肤」或皮肤库里的那张卡片');
    }
    if (p.skinPath) p.skinPath = adoptFile(p.skinPath, 'skins', `skin-${id}.png`);
    if (p.capePath) p.capePath = adoptFile(p.capePath, 'capes', `cape-${id}.png`);
    const list = accounts().map((a) => (a.id === id ? { ...a, ...p } : a));
    saveAccounts(list);
    return list.find((a) => a.id === id);
  });

  // 版本列表 / 安装
  ipcMain.handle('versions:list', async (e, force) => versions.list({ force }));

  ipcMain.handle('install:vanilla', async (e, payload) => {
    const { versionId, officialUrl, name } = payload;
    const report = (p, text) => { try { win.webContents.send('task:progress', { id: versionId, p, text }); } catch {} };
    const log = (t) => { try { win.webContents.send('task:log', { id: versionId, text: t }); } catch {} };
    const t = taskSignal(payload.taskId || versionId);
    const release = beginInstall(`原版 ${versionId}`);
    try {
      await installer.install({ id: versionId, officialUrl, dir: gameDir(), onProgress: report, onLog: log, signal: t.signal });
    } finally { t.done(); release(); }

    const meta = {
      name: name || versionId,
      version: versionId,
      loader: 'vanilla',
      loaderVersion: '',
      createdAt: Date.now(),
    };
    fs.writeFileSync(path.join(gameDir(), 'versions', versionId, 'ael.json'), JSON.stringify(meta, null, 2));
    const list = readInstances();
    store.set('instances', list.map((i) => i.id));
    if (!store.get('selectedInstance')) store.set('selectedInstance', versionId);
    return { id: versionId, ...meta };
  });


  // 内容市场：模组 / 资源包 / 光影（Modrinth）
  // 聚合搜索：Modrinth 永远可用；CurseForge 需要用户在设置里填 API Key
  ipcMain.handle('content:search', async (e, payload = {}) => {
    const source = payload.source || 'all';
    const cfg = store.get();
    const base = { query: payload.query || '', kind: payload.kind || 'mod', gameVersion: payload.gameVersion || '', loader: payload.loader || '', limit: payload.limit || 24, offset: payload.offset || 0 };
    const cfBase = { ...base, index: payload.offset || 0 };
    if (source === 'curseforge') return curseforge.search(cfg, cfBase);
    if (source === 'modrinth') return modrinth.search(base);
    const [mr, cf] = await Promise.all([
      modrinth.search(base).catch(() => ({ total: 0, hits: [] })),
      curseforge.search(cfg, cfBase).catch(() => ({ total: 0, hits: [] })),
    ]);
    const hits = [...mr.hits, ...cf.hits].sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
    return { total: mr.total + cf.total, hits, cfOff: !cf.hits.length };
  });

  ipcMain.handle('content:versions', async (e, payload = {}) => {
    if (payload.source === 'curseforge') {
      return curseforge.files(store.get(), {
        modId: payload.projectId,
        kind: payload.kind || 'mod',
        gameVersion: payload.gameVersion || '',
        loader: payload.loader || '',
      });
    }
    return modrinth.versions(payload.projectId, payload);
  });

  // CurseForge 版本的前置：递归到底（前置的前置也要装）。
  // 算出来的树顺手缓存一份，安装时按 id 取用，免得再打一轮 API。
  const cfTreeCache = new Map();
  ipcMain.handle('content:cfDeps', async (e, { version, kind, instanceId }) => {
    if (!version) return [];
    const cfg = store.get();
    const inst = readInstances().find((i) => i.id === (instanceId || store.get('selectedInstance'))) || {};
    const tree = await curseforge.depTree(cfg, {
      version,
      gameVersion: inst.version || '',
      loader: inst.loader || '',
    });
    cfTreeCache.set(String(version.id || version.fileName), tree);
    if (cfTreeCache.size > 20) cfTreeCache.delete(cfTreeCache.keys().next().value);
    return tree.map((d) => ({ ...d, file: undefined }));
  });

  // 一次把整棵树装完：已存在的同名文件跳过，单个失败不影响其它
  ipcMain.handle('content:installCFDeps', async (e, { version, kind, instanceId, projectIds }) => {
    const key = String((version && (version.id || version.fileName)) || '');
    let tree = cfTreeCache.get(key);
    if (!tree) {
      const cfg = store.get();
      const inst = readInstances().find((i) => i.id === (instanceId || store.get('selectedInstance'))) || {};
      tree = await curseforge.depTree(cfg, { version, gameVersion: inst.version || '', loader: inst.loader || '' });
    }
    const want = new Set(Array.isArray(projectIds) && projectIds.length ? projectIds.map(String) : []);
    const folder = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' }[kind] || 'mods';
    const dir = path.join(contentDir(instanceId), folder);
    fs.mkdirSync(dir, { recursive: true });
    let installed = 0, skipped = 0;
    const failed = [];
    for (const d of tree) {
      if (want.size && !want.has(String(d.projectId))) continue;
      if (!d.file) { failed.push(d.title); continue; }
      const dest = path.join(dir, d.file.fileName);
      if (fs.existsSync(dest)) { skipped++; continue; }
      try {
        await curseforge.download(d.file, dest, (p) => {
          try { win.webContents.send('task:progress', { id: 'content', p, text: `前置 ${d.title}` }); } catch {}
        });
        installed++;
        try { win.webContents.send('task:log', { id: 'deps', text: `前置 ${d.title}${d.depth > 1 ? `（${d.depth} 级）` : ''} 已装` }); } catch {}
      } catch (err) {
        failed.push(d.title + '：' + err.message);
      }
    }
    return { installed, skipped, failed, total: tree.length };
  });

  ipcMain.handle('content:installCF', async (e, { version, kind, instanceId }) => {
    const folder = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' }[kind] || 'mods';
    const dest = path.join(contentDir(instanceId), folder, version.fileName);
    await curseforge.download(version, dest, (p, text) => {
      try { win.webContents.send('task:progress', { id: 'content', p, text }); } catch {}
    });
    return { fileName: version.fileName };
  });

  ipcMain.handle('content:installCFDep', async (e, { projectId, kind, instanceId }) => {
    const cfg = store.get();
    const inst = readInstances().find((i) => i.id === (instanceId || store.get('selectedInstance'))) || {};
    const files = await curseforge.files(cfg, { modId: projectId, kind, gameVersion: inst.version || '', loader: inst.loader || '' });
    const f = files[0];
    if (!f) throw new Error('没找到可用文件');
    const folder = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' }[kind] || 'mods';
    await curseforge.download(f, path.join(contentDir(instanceId), folder, f.fileName));
    return { fileName: f.fileName };
  });

  ipcMain.handle('content:install', async (e, { kind, projectId, versionId, instanceId }) => {
    const list = await modrinth.versions(projectId, { kind, gameVersion: '', loader: '' });
    const v = list.find((x) => x.id === versionId);
    if (!v) throw new Error('这个版本已经不可用了，换一个试试');
    const res = await modrinth.install({
      gameDir: contentDir(instanceId),
      kind,
      version: v,
      onProgress: (p, text) => { try { win.webContents.send('task:progress', { id: 'content', p, text }); } catch {} },
    });
    return res;
  });

  ipcMain.handle('content:list', (e, { kind, instanceId }) => {
    const dir = contentDir(instanceId);
    const files = modrinth.list(dir, kind);
    const market = readMarketMeta(instanceId);
    const rows = files.map((f) => {
      const onDisk = path.join(dir, modrinth.KIND_FOLDER[kind], f.fileName);
      let meta = jarmeta.inspect(onDisk, kind);
      const rec = market[f.fileName] || market[f.fileName.replace(/\.disabled$/, '')];
      if (rec) {
        meta = {
          ...meta,
          name: rec.name || meta.name,
          icon: meta.icon || rec.icon || '',
          description: meta.description || rec.description || '',
          source: rec.source || '',
          projectId: rec.projectId || '',
        };
      }
      return { ...f, enabled: !f.fileName.endsWith('.disabled'), meta };
    });

    // 后台按文件 sha1 去 Modrinth 反查项目图标 / 正式名称（FCL 也是这么做的），查到再推给前端
    if (kind !== 'saves') {
      setTimeout(async () => {
        const need = rows
          .filter((r) => !(r.meta && r.meta.projectId))
          .map((r) => ({ fileName: r.fileName.replace(/\.disabled$/, ''), path: path.join(dir, modrinth.KIND_FOLDER[kind], r.fileName.replace(/\.disabled$/, '')) }))
          .filter((x) => fs.existsSync(x.path));
        if (!need.length) return;
        try {
          const found = await remoteicon.lookupMany(need, { concurrency: 4, timeout: 12000 });
          if (found.length && win && !win.isDestroyed()) {
            win.webContents.send('content:icons', { instanceId, items: found });
          }
        } catch {}
      }, 120);
    }

    return rows;
  });

  ipcMain.handle('content:remove', (e, { kind, fileName, instanceId }) => modrinth.remove(contentDir(instanceId), kind, fileName));

  // 启用 / 禁用：改后缀，不动文件本身
  ipcMain.handle('content:toggle', (e, { kind, fileName, instanceId }) => {
    const folder = modrinth.KIND_FOLDER[kind];
    if (!folder) throw new Error('未知内容类型');
    const base = path.join(contentDir(instanceId), folder);
    const from = path.join(base, path.basename(fileName));
    if (!fs.existsSync(from)) throw new Error('文件不存在');
    const disabled = from.endsWith('.disabled');
    const to = disabled ? from.slice(0, -'.disabled'.length) : `${from}.disabled`;
    fs.renameSync(from, to);
    return { fileName: path.basename(to), enabled: disabled };
  });

  // 手动导入本地文件
  ipcMain.handle('content:import', async (e, { kind, instanceId }) => {
    const folder = modrinth.KIND_FOLDER[kind];
    if (!folder) throw new Error('未知内容类型');
    const r = await dialog.showOpenDialog(win, {
      title: '选择要导入的文件',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: kind === 'mod' ? '模组' : '压缩包', extensions: ['jar', 'zip'] }],
    });
    if (r.canceled) return [];
    const dir = path.join(contentDir(instanceId), folder);
    fs.mkdirSync(dir, { recursive: true });
    const out = [];
    for (const f of r.filePaths) {
      const dest = path.join(dir, path.basename(f));
      fs.copyFileSync(f, dest);
      out.push(path.basename(dest));
    }
    return out;
  });

  // 递归依赖：先看树，再一键装
  ipcMain.handle('content:dependencyTree', async (e, { versionId }) => modrinth.dependencyTree(versionId));

  ipcMain.handle('content:installTree', async (e, { versionId, kind, instanceId }) => {
    const inst = readInstances().find((i) => i.id === (instanceId || store.get('selectedInstance')));
    const gv = (inst && inst.version) || '';
    const ld = (inst && inst.loader) || '';
    const tree = await modrinth.dependencyTree(versionId);
    const dir = contentDir(instanceId);
    let installed = 0;
    for (const d of tree) {
      try {
        let v = null;
        if (d.versionId) {
          const all = await modrinth.versions(d.projectId, { kind, gameVersion: gv, loader: ld });
          v = all.find((x) => x.id === d.versionId) || null;
        }
        if (!v) {
          const all = await modrinth.versions(d.projectId, { kind, gameVersion: gv, loader: ld });
          v = all[0] || null;
        }
        if (!v) continue;
        await modrinth.install({ gameDir: dir, kind, version: v });
        installed++;
      } catch (err) {
        try { win.webContents.send('task:log', { id: 'deps', text: `前置 ${d.title} 安装失败：${err.message}` }); } catch {}
      }
    }
    return { installed, total: tree.length };
  });

  // 依赖：列出一个 Modrinth 版本的必需前置
  ipcMain.handle('content:dependencies', async (e, { versionId }) => modrinth.dependencies(versionId));

  // 一键补依赖：按当前实例的游戏版本 / 加载器挑一个合适版本装上
  ipcMain.handle('content:installDependency', async (e, { projectId, kind, instanceId, gameVersion, loader }) => {
    const inst = readInstances().find((i) => i.id === (instanceId || store.get('selectedInstance')));
    const gv = gameVersion || (inst && inst.version) || '';
    const ld = loader || (inst && inst.loader) || '';
    const list = await modrinth.versions(projectId, { kind, gameVersion: gv, loader: ld });
    const v = list[0];
    if (!v) throw new Error('这个前置没有适配当前版本的发布');
    const res = await modrinth.install({ gameDir: contentDir(instanceId), kind, version: v });
    return { fileName: res.fileName, versionNumber: v.versionNumber };
  });

  /* ---------------- 微软正版登录 ---------------- */

  let pendingMs = null;

  // 记住「这个 ID 真的能用」，下次 6 小时内优先它（clientid.resolve 会读 msIdGood）
  function markMsGood(id) {
    if (!id) return;
    if (msClientRes().mode !== 'builtin') return;
    if (!clientid.builtinList().some((v) => v.id === id)) return;
    try { store.set('msIdGood', { id, at: Date.now() }); } catch {}
  }

  // 依次用 chain 里的 ID 申请设备码：某个被停用/限流就换下一个，全部失败才报错（人话）
  async function applyDeviceCode(chain, fromIndex, tried) {
    for (let i = fromIndex; i < chain.length; i += 1) {
      const clientId = chain[i];
      try {
        const d = await auth.startDeviceLogin(clientId);
        // 设备码被受理，说明这个 ID 现在是活的：记下来，下次直接优先用它
        markMsGood(clientId);
        pendingMs = { clientId, chain, index: i, deviceCode: d.deviceCode, startedAt: Date.now(), tried };
        return {
          userCode: d.userCode, verificationUri: d.verificationUri, expiresIn: d.expiresIn,
          interval: d.interval, message: d.message, index: i, total: chain.length, switched: tried.length > 0,
        };
      } catch (e) {
        const c = clientid.classify(e, 'start');
        tried.push({ id: clientId, code: c.code, why: c.text });
        if (!c.switchable) throw new Error(c.text);
      }
    }
    throw new Error(clientid.allFailedText(tried, msClientRes().mode));
  }

  ipcMain.handle('accounts:msStart', async () => {
    const res = msClientRes();
    const chain = (res.chain || []).filter(Boolean);
    if (!chain.length) {
      throw new Error(res.mode === 'custom'
        ? '现在用的是「我自己的 ID」，但还没有填。到「设置 → 账号与登录」填一个，或把来源切回「内置标识」。'
        : '启动器里没有可用的微软应用标识，请到「设置 → 账号与登录」检查。');
    }
    return applyDeviceCode(chain, 0, []);
  });

  // 同一时刻只允许一个轮询在路上。以前连点两次「登录」会出现两条定时器，
  // 第一条把验证码换掉了，第二条再拿同一个 device_code 去问，微软就回
  // AADSTS70000「device_code has already been used」——玩家看到的就是一串报错。
  let msPolling = false;

  ipcMain.handle('accounts:msPoll', async () => {
    if (!pendingMs) throw new Error('这次登录已经结束了，重新点一次登录');
    if (msPolling) return { pending: true };
    if (Date.now() - pendingMs.startedAt > 16 * 60 * 1000) {
      pendingMs = null;
      throw new Error('设备码已过期，请重新开始登录');
    }
    let tokens;
    msPolling = true;
    try {
      tokens = await auth.pollDeviceLogin(pendingMs.clientId, pendingMs.deviceCode);
    } catch (e) {
      msPolling = false;
      if (e.code === 'authorization_pending') return { pending: true };
      if (e.code === 'slow_down') return { pending: true, slow: true };
      const c = clientid.classify(e, 'poll');
      // 轮询阶段被判「这个标识不能用了」：设备码是和 ID 绑死的，只能换 ID 重新申请一套
      if (c.switchable && pendingMs.chain && pendingMs.index + 1 < pendingMs.chain.length) {
        const tried = [...(pendingMs.tried || []), { id: pendingMs.clientId, code: c.code, why: c.text }];
        const next = await applyDeviceCode(pendingMs.chain, pendingMs.index + 1, tried);
        return { pending: true, restarted: next };
      }
      if (c.switchable) {
        const tried = [...((pendingMs && pendingMs.tried) || []), { id: pendingMs && pendingMs.clientId, code: c.code, why: c.text }];
        pendingMs = null;
        throw new Error(clientid.allFailedText(tried, msClientRes().mode));
      }
      pendingMs = null;
      throw new Error(c.text);
    }
    // 验证码这时已经用掉了：先把会话摘下来，后面换票哪怕失败，
    // 也不会有人再拿同一个 device_code 去轮询（那只会拿到 AADSTS70000）
    const session = pendingMs;
    pendingMs = null;
    msPolling = false;
    let acc;
    try {
      acc = await auth.finishLogin({ clientId: session.clientId, tokens });
    } catch (e) {
      const c = clientid.classify(e, 'xsts');
      throw new Error(`${c.text}（这次验证码已经用掉了，处理好之后再点一次登录，拿新的验证码）`);
    }
    if (acc.skinUrl) {
      try {
        const dest = path.join(userRoot(), 'media', 'skins', `ms-${acc.uuid}.png`);
        await net.download([acc.skinUrl], dest, { timeout: 60000 });
        acc.skinPath = dest;
      } catch {}
    }

    const list = accounts();
    if (list.some((a) => a.uuid && a.uuid === acc.uuid)) {
      // 同一账号重复登录，覆盖旧凭据
      const idx = list.findIndex((a) => a.uuid === acc.uuid);
      list[idx] = { ...list[idx], ...acc, id: list[idx].id };
      saveAccounts(list);
      return { account: list[idx], updated: true };
    }
    list.push(acc);
    saveAccounts(list);
    if (!store.get('selectedAccount')) store.set('selectedAccount', acc.id);
    return { account: acc };
  });

  ipcMain.handle('accounts:msRefresh', async (e, id) => {
    const list = accounts();
    const acc = list.find((a) => a.id === id);
    if (!acc || acc.type !== 'microsoft') throw new Error('不是微软账号');
    if (acc._locked) throw new Error(LOCKED_MSG);
    // 老账号可能存着某个内置 ID：那个 ID 被停用后，刷新会失败，这里自动换一个内置 ID 再试
    let fresh;
    try {
      fresh = await auth.ensureFresh(acc);
    } catch (e) {
      const c = clientid.classify(e, 'poll');
      const ids = clientid.builtinList().map((v) => v.id);
      const usedBuiltin = ids.includes(String(acc.clientId || '').toLowerCase());
      if (!c.switchable) throw new Error(c.text);
      if (!usedBuiltin || !acc.refreshToken) throw new Error(e.message || c.text);
      let ok = null;
      for (const id of ids) {
        if (id === acc.clientId) continue;
        try { ok = await auth.ensureFresh({ ...acc, clientId: id }); break; } catch {}
      }
      if (!ok) throw new Error(clientid.allFailedText([{ code: c.code }], 'builtin'));
      markMsGood(ok.clientId);
      fresh = ok;
    }
    if (fresh.skinUrl) {
      try {
        const dest = path.join(userRoot(), 'media', 'skins', `ms-${fresh.uuid}.png`);
        await net.download([fresh.skinUrl], dest, { timeout: 60000 });
        fresh.skinPath = dest;
      } catch {}
    }
    saveAccounts(list.map((a) => (a.id === id ? fresh : a)));
    return fresh;
  });

  // 换皮肤的唯一入口：微软账号必须走正版（上传到 Mojang），离线账号只改本机文件。
  // 以前不管什么账号都只改 skinPath，微软账号就会出现「启动器里换了、游戏里没变」。
  ipcMain.handle('accounts:applySkin', async (e, id, srcPath, variant) => {
    const list = accounts();
    const acc = list.find((a) => a.id === id);
    if (!acc) throw new Error('找不到这个账号，列表可能刚被改过，刷新一下再试');
    if (!srcPath || !fs.existsSync(srcPath)) throw new Error('皮肤文件不在原来的位置了（可能被移动或删掉）。重新选一张。');
    const v = variant === 'slim' ? 'slim' : 'classic';
    // 离线账号直接用原路径（皮肤库/媒体目录里的文件本来就稳定），不重复复制；
    // 微软账号要先拷一份稳定的本地文件再上传，上传和预览都用它
    const saved = acc.type === 'microsoft' ? writeMedia('skins', srcPath) : srcPath;
    if (acc.type === 'microsoft') {
      // 错误文案统一由上面的 ipcMain.handle 包装层翻成人话，这里不重复处理
      const fresh = await auth.ensureFresh(acc);
      await auth.uploadSkin(fresh, saved, v);
      // 顺序很重要：fresh 里有刚轮换过的 refresh token 和新的 access token，
      // 让 acc 盖上去会把它们写回旧值 —— 下次启动就又过期了
      const next = { ...acc, ...fresh, skinPath: saved, variant: v, skinSource: 'mojang', skinUploadedAt: Date.now() };
      saveAccounts(list.map((a) => (a.id === id ? next : a)));
      return { account: next, uploaded: true };
    }
    const next = { ...acc, skinPath: saved, variant: v, skinSource: 'local' };
    saveAccounts(list.map((a) => (a.id === id ? next : a)));
    return { account: next, uploaded: false };
  });

  /* ---------------- 模组加载器 ---------------- */

  ipcMain.handle('loaders:versions', async (e, { kind, gameVersion }) => loaders.listLoaderVersions(kind, gameVersion));

  ipcMain.handle('loaders:install', async (e, payload) => {
    const { kind, gameVersion, loaderVersion, name } = payload;
    const log = (t) => { try { win.webContents.send('task:log', { id: 'loader', text: t }); } catch {} };
    const report = (p, text) => { try { win.webContents.send('task:progress', { id: 'loader', p, text }); } catch {} };
    const t = taskSignal(payload.taskId || 'loader');
    const release = beginInstall(`${LOADER_LABEL[kind] || kind} ${gameVersion}`);
    let res;
    try {
      res = await loaders.install({
        kind, gameVersion, loaderVersion, dir: gameDir(), userRoot: userRoot(),
        javaPath: store.get('javaPath'), onProgress: report, onLog: log, signal: t.signal,
      });
    } finally { t.done(); release(); }
    const meta = {
      name: name || res.id,
      version: gameVersion,
      loader: kind,
      loaderVersion: res.loaderVersion || '',
      createdAt: Date.now(),
    };
    fs.writeFileSync(path.join(gameDir(), 'versions', res.id, 'ael.json'), JSON.stringify(meta, null, 2));
    store.set('instances', readInstances().map((i) => i.id));
    return { id: res.id, ...meta };
  });

  /* ---------------- 整合包 ---------------- */

  // preload 把拖进来的文件路径发上来，这里转发给界面去走导入流程
  ipcMain.on('ui:dropped', (e, paths) => {
    try { e.sender.send('ui:dropped', Array.isArray(paths) ? paths : []); } catch {}
  });
  ipcMain.on('ui:dropFailed', (e, ok) => {
    try { e.sender.send('ui:dropFailed', ok); } catch {}
  });

  ipcMain.handle('modpack:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择整合包',
      filters: [{ name: '整合包', extensions: ['mrpack', 'zip'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return { path: r.filePaths[0], name: path.basename(r.filePaths[0]).replace(/\.(mrpack|zip)$/i, '') };
  });

  // 只读识别：不装，先告诉用户这是哪种包、要装哪个版本
  ipcMain.handle('modpack:analyze', async (e, file) => {
    if (!file || !fs.existsSync(file)) throw new Error('文件不在了：' + file);
    return { file, size: fs.statSync(file).size, ...modpack.analyze(file) };
  });

  // 导入即装：识别包里的 MC 版本与加载器，把原版和加载器一起装好
  ipcMain.handle('modpack:import', async (e, { file, name, gameVersion, loader, loaderVersion, taskId }) => {
    if (!file || !fs.existsSync(file)) throw new Error('文件不在了：' + file);
    const id = 'modpack';
    const log = (t) => { try { win.webContents.send('task:log', { id, text: t }); } catch {} };
    const report = (p, text) => { try { win.webContents.send('task:progress', { id: 'modpack', p, text }); } catch {} };
    const info = modpack.analyze(file);
    log(`识别为 ${info.kind}：${info.name} / 版本 ${info.gameVersion || '（包内没写）'} / 加载器 ${info.loader}${info.loaderVersion ? ' ' + info.loaderVersion : ''}`);
    const t = taskSignal(taskId || 'modpack');
    const release = beginInstall(`整合包 ${name || info.name || info.gameVersion}`);
    let res;
    try {
      res = await modpack.installFromFile({
        file,
        dir: gameDir(),
        name: name || info.name,
        javaPath: store.get('javaPath'),
        curseforgeKey: store.get('curseforgeKey') || '',
        override: gameVersion ? { gameVersion, loader: loader || info.loader, loaderVersion: loaderVersion || '' } : null,
        onProgress: report,
        onLog: log,
        signal: t.signal,
      });
    } finally { t.done(); release(); }
    const meta = {
      name: name || info.name || res.instanceId,
      version: res.gameVersion,
      loader: res.loader,
      loaderVersion: res.loaderVersion || '',
      modpack: true,
      imported: true,
      createdAt: Date.now(),
    };
    fs.writeFileSync(path.join(gameDir(), 'versions', res.instanceId, 'ael.json'), JSON.stringify(meta, null, 2));
    const list = readInstances();
    store.set('instances', list.map((i) => i.id));
    store.set('selectedInstance', res.instanceId);
    return { id: res.instanceId, ...meta, failed: res.failed || [] };
  });

  // 旧入口保留（下载页以外的调用点都走 import），行为与导入一致
  ipcMain.handle('modpack:install', async (e, payload) => {
    const { file, name, gameVersion, loader, loaderVersion, taskId } = payload || {};
    if (!file || !fs.existsSync(file)) throw new Error('文件不在了：' + file);
    const id = 'modpack';
    const log = (t) => { try { win.webContents.send('task:log', { id, text: t }); } catch {} };
    const report = (p, text) => { try { win.webContents.send('task:progress', { id, p, text }); } catch {} };
    const info = modpack.analyze(file);
    const t = taskSignal(taskId || 'modpack');
    const release = beginInstall(`整合包 ${name || info.name || info.gameVersion}`);
    let res;
    try {
      res = await modpack.installFromFile({
        file,
        dir: gameDir(),
        name: name || info.name,
        javaPath: store.get('javaPath'),
        curseforgeKey: store.get('curseforgeKey') || '',
        override: gameVersion ? { gameVersion, loader: loader || info.loader, loaderVersion: loaderVersion || '' } : null,
        onProgress: report,
        onLog: log,
        signal: t.signal,
      });
    } finally { t.done(); release(); }
    const meta = {
      name: name || info.name || res.instanceId,
      version: res.gameVersion,
      loader: res.loader,
      loaderVersion: res.loaderVersion || '',
      modpack: true,
      imported: true,
      createdAt: Date.now(),
    };
    fs.writeFileSync(path.join(gameDir(), 'versions', res.instanceId, 'ael.json'), JSON.stringify(meta, null, 2));
    const list = readInstances();
    store.set('instances', list.map((i) => i.id));
    store.set('selectedInstance', res.instanceId);
    return { id: res.instanceId, ...meta, failed: res.failed || [] };
  });

  ipcMain.handle('modpack:installFromModrinth', async (e, { projectId, versionId, gameVersion, taskId }) => {
    const log = (t) => { try { win.webContents.send('task:log', { id: 'modpack', text: t }); } catch {} };
    const report = (p, text) => { try { win.webContents.send('task:progress', { id: 'modpack', p, text }); } catch {} };
    const list = await modrinth.versions(projectId, { kind: 'modpack' });
    const v = list.find((x) => x.id === versionId);
    if (!v) throw new Error('这个整合包版本已经不可用了');
    const tmp = path.join(userRoot(), 'cache', `${v.fileName || v.id}.mrpack`);
    await net.download([v.file.url], tmp, {
      sha1: v.file.hashes && v.file.hashes.sha1,
      timeout: 600000,
      onProgress: (p, _l, _t) => report(p * 0.15, '下载整合包'),
    });
    const t = taskSignal(taskId || 'modpack');
    const release = beginInstall(`整合包 ${v.name || v.versionNumber}`);
    let res;
    try {
      res = await modpack.install({
        file: tmp, dir: gameDir(), instanceDir: instanceDir(), name: v.name || v.versionNumber,
        javaPath: store.get('javaPath'),
        onProgress: (p, x) => report(0.15 + p * 0.85, x),
        onLog: log,
        signal: t.signal,
      });
    } finally { t.done(); release(); }
    if (res.instanceId) {
      let icon = '';
      try {
        const proj = await modrinth.project(String(projectId));
        const iconUrl = proj && proj.icon;
        if (iconUrl) {
          const dir = path.join(userRoot(), 'media', 'packs');
          fs.mkdirSync(dir, { recursive: true });
          const dest = path.join(dir, res.instanceId + (iconUrl.endsWith('.png') ? '.png' : '.webp'));
          await net.download(iconUrl, dest, {});
          icon = 'packs/' + path.basename(dest);
        }
      } catch {}
      const meta = {
        name: res.name || v.versionNumber,
        version: res.gameVersion,
        loader: res.loader,
        loaderVersion: res.loaderVersion || '',
        modpack: true,
        icon,
        projectId: String(projectId),
        createdAt: Date.now(),
      };
      fs.writeFileSync(path.join(gameDir(), 'versions', res.instanceId, 'ael.json'), JSON.stringify(meta, null, 2));
      store.set('instances', readInstances().map((i) => i.id));
      store.set('selectedInstance', res.instanceId);
      return { id: res.instanceId, ...meta, failed: res.failed || [] };
    }
    return res;
  });

  /* ---------------- 导出整合包 ---------------- */

  // 盘点实例里能导出的东西（模组数、世界列表、各自多大）
  ipcMain.handle('modpack:exportInspect', async (e, instanceId) => {
    const id = instanceId || store.get('selectedInstance');
    const inst = readInstances().find((x) => x.id === id) || {};
    const info = exportpack.inspect(contentDir(id));
    return { instanceId: id, name: inst.name || id, gameVersion: inst.version || '', loader: inst.loader || 'vanilla', loaderVersion: inst.loaderVersion || '', ...info };
  });

  // 导出：mrpack（默认）或 CurseForge zip，只打文件、不写下载链接
  ipcMain.handle('modpack:export', async (e, payload = {}) => {
    const id = payload.instanceId || store.get('selectedInstance');
    const inst = readInstances().find((x) => x.id === id) || {};
    const format = payload.format === 'curseforge' ? 'curseforge' : 'mrpack';
    const packName = payload.name || inst.name || id;
    const packVersion = payload.packVersion || '1.0.0';
    const defName = exportpack.defaultFileName(packName, packVersion, format);

    let outFile = payload.outFile;
    if (!outFile) {
      const r = await dialog.showSaveDialog(win, {
        title: '导出整合包',
        defaultPath: path.join(app.getPath('documents'), defName),
        filters: [{ name: format === 'mrpack' ? 'Modrinth 整合包' : 'CurseForge 整合包', extensions: [format === 'mrpack' ? 'mrpack' : 'zip'] }],
      });
      if (r.canceled || !r.filePath) return null;
      outFile = r.filePath;
    }

    const log = (t) => { try { win.webContents.send('task:log', { id: 'modpack', text: t }); } catch {} };
    const report = (p, text) => { try { win.webContents.send('task:progress', { id: 'modpack', p, text }); } catch {} };

    const res = await exportpack.exportPack({
      root: contentDir(id),
      name: packName,
      packVersion,
      gameVersion: payload.gameVersion || inst.version || '',
      loader: payload.loader || inst.loader || 'vanilla',
      loaderVersion: payload.loaderVersion || inst.loaderVersion || '',
      format,
      outFile,
      include: payload.include || {},
      onProgress: report,
      onLog: log,
    });
    try { shell.showItemInFolder(outFile); } catch {}
    return res;
  });


  /* ---------------- 陶瓦联机 ---------------- */

  const linkRoot = () => path.join(userRoot(), 'terracotta');
  const linkKernel = () => terracotta.kernelOf(store.get('terracottaKernel') || terracotta.DEFAULT_KERNEL);

  ipcMain.handle('link:prepare', async () => {
    const log = (t) => { try { win.webContents.send('link:log', { text: t }); } catch {} };
    const kernel = linkKernel();
    const port = await terracotta.start(linkRoot(), kernel, log);
    return { port, kernel, kernels: terracotta.KERNELS, meta: await terracotta.meta(port), state: await terracotta.state(port), attribution: terracotta.ATTR };
  });

  ipcMain.handle('link:state', async () => {
    const port = await terracotta.start(linkRoot(), linkKernel());
    return terracotta.state(port);
  });

  ipcMain.handle('link:host', async (e, { player, room, nodes }) => {
    const port = await terracotta.start(linkRoot(), linkKernel());
    await terracotta.hostRoom(port, { player, room, nodes });
    return terracotta.state(port);
  });

  ipcMain.handle('link:join', async (e, { player, room }) => {
    const port = await terracotta.start(linkRoot(), linkKernel());
    await terracotta.joinRoom(port, { player, room });
    return terracotta.state(port);
  });

  ipcMain.handle('link:reset', async () => {
    const port = await terracotta.start(linkRoot(), linkKernel());
    await terracotta.reset(port);
    return terracotta.state(port);
  });

  ipcMain.handle('link:log', async () => {
    const port = await terracotta.start(linkRoot(), linkKernel());
    return terracotta.log(port);
  });

  ipcMain.handle('link:stop', async () => { await terracotta.shutdown(); return true; });

  // 更新日志：直接读随包附带的 CHANGELOG.md，不依赖 GitHub 上那份 README 有没有同步
  ipcMain.handle('app:changelog', async () => {
    const cands = [
      path.join(__dirname, '..', 'CHANGELOG.md'),
      path.join(process.resourcesPath || '', 'CHANGELOG.md'),
      path.join(app.getAppPath ? app.getAppPath() : '', 'CHANGELOG.md'),
    ];
    for (const p of cands) {
      try {
        if (p && fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
      } catch {}
    }
    return '';
  });

  // 联机自检：内核版本 / 组网方式 / 公共节点 / 内核日志，四件事摆一起，
  // 把"启动器的问题"和"陶瓦内核或系统的问题"分开，不用用户自己开 cmd
  ipcMain.handle('link:diag', async () => {
    let port = 0, meta = null;
    try { port = await terracotta.start(linkRoot(), linkKernel()); meta = await terracotta.meta(port); } catch {}
    return linkdiag.diag({ userData: linkRoot(), port, kernel: linkKernel(), meta });
  });

  // 切换联机内核版本：0.4.2 砍掉了旧房间格式，和 FCL/PCL2CE 联不上，能随时退回 0.4.1
  ipcMain.handle('link:kernel', async (e, kernel) => {
    const k = terracotta.kernelOf(kernel);
    store.set('terracottaKernel', k);
    await terracotta.shutdown();
    return { kernel: k, kernels: terracotta.KERNELS };
  });

  ipcMain.handle('instances:list', () => readInstances());

  ipcMain.handle('instance:saves', (e, id) => {
    const dir = path.join(contentDir(id), 'saves');
    try {
      return fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isDirectory())
        .map((f) => ({ name: f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }));
    } catch { return []; }
  });

  ipcMain.handle('instance:deleteSave', (e, { id, name }) => {
    const p = path.join(contentDir(id), 'saves', path.basename(name));
    fs.rmSync(p, { recursive: true, force: true });
    return true;
  });

  ipcMain.handle('instance:setAccount', (e, { id, accountId }) => {
    const p = path.join(gameDir(), 'versions', id, 'ael.json');
    if (!fs.existsSync(p)) throw new Error('实例不存在');
    const meta = JSON.parse(fs.readFileSync(p, 'utf8'));
    fs.writeFileSync(p, JSON.stringify({ ...meta, accountId: accountId || '' }, null, 2));
    return { id, ...meta, accountId: accountId || '' };
  });

  ipcMain.handle('instance:openFolder', (e, id) => {
    const dir = contentDir(id);
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('instances:rename', (e, id, name) => {
    const p = path.join(gameDir(), 'versions', id, 'ael.json');
    if (!fs.existsSync(p)) throw new Error('实例不存在');
    const meta = JSON.parse(fs.readFileSync(p, 'utf8'));
    fs.writeFileSync(p, JSON.stringify({ ...meta, name }, null, 2));
    return { id, ...meta, name };
  });

  ipcMain.handle('instances:delete', (e, id) => {
    const dir = path.join(gameDir(), 'versions', id);
    fs.rmSync(dir, { recursive: true, force: true });
    return readInstances();
  });

  // Java
  ipcMain.handle('data:info', () => ({
    current: userRoot(),
    legacy: legacyRoot(),
    install: appBaseDir(),
    // 默认位置按版本走：安装版是 %APPDATA%\...\data，便携版才是 exe 旁边的 AnvilExplorerData
    default: defaultRoot(),
    portable: !!(process.env.PORTABLE_EXECUTABLE_DIR && !setupWizard.installedInfo()),
    // 排查「C 盘还在长文件」用：Electron 自己的运行时目录到底落在哪
    runtime: app.getPath('userData'),
    temp: process.env.TEMP || process.env.TMP || '',
  }));

  // 一键迁移：把现有 minecraft / cache / java / media / plugins 全部搬到新目录
  ipcMain.handle('data:migrate', async (e, target) => {
    const from = userRoot();
    const to = target || defaultRoot();
    if (path.resolve(from) === path.resolve(to)) return { target: to, moved: 0, samePath: true };
    const log = (t) => { try { win.webContents.send('task:log', { id: 'migrate', text: t }); } catch {} };
    const report = (p, text) => { try { win.webContents.send('task:progress', { id: 'migrate', p, text }); } catch {} };
    fs.mkdirSync(to, { recursive: true });
    const items = ['minecraft', 'cache', 'java', 'media', 'plugins', 'skins'];
    let done = 0;
    for (const name of items) {
      const src = path.join(from, name);
      if (!fs.existsSync(src)) continue;
      const dst = path.join(to, name);
      log(`正在迁移 ${name} …`);
      try {
        fs.cpSync(src, dst, { recursive: true, force: false, errorOnExist: false, dereference: true });
      } catch (err) {
        throw new Error(`迁移 ${name} 失败：${err.message}（目标目录可能没权限，可换个目录再试）`);
      }
      done++;
      report(done / items.length, `已迁移 ${name}`);
    }
    if (done === 0) throw new Error('当前目录没有可迁移的数据');
    store.set('dataRoot', to);
    // 安装版：把标记里的 dataRoot 一起更新，否则卸载时会按旧路径找数据
    try { setupWizard.setDataRoot && setupWizard.setDataRoot(to); } catch {}
    return { target: to, moved: done, size: dirSize(to) };
  });

  ipcMain.handle('link:importKernel', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择 terracotta 内核包',
      filters: [{ name: '内核包', extensions: ['exe', 'tar.gz', 'tgz', 'gz'] }, { name: '全部文件', extensions: ['*'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const dest = terracotta.importKernel(userRoot(), r.filePaths[0], linkKernel());
    return { path: dest };
  });

  ipcMain.handle('dialog:pickDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: '选择数据目录', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  // 查某个实例/游戏版本需要的 Java 大版本，本机有没有
  ipcMain.handle('java:check', async (e, payload = {}) => {
    let major = null;
    if (payload.instanceId) {
      const jp = path.join(gameDir(), 'versions', payload.instanceId, `${payload.instanceId}.json`);
      try {
        const json = JSON.parse(fs.readFileSync(jp, 'utf8'));
        major = (json.javaVersion && json.javaVersion.majorVersion) || null;
      } catch {}
    }
    if (!major) major = javaauto.majorFor(payload.gameVersion || payload.instanceId || '1.20');

    // 用户已经指定过 Java（全局或这个实例）就直接认它，别再弹“没有 Java”
    const inst = payload.instanceId ? (readInstances().find((i) => i.id === payload.instanceId) || {}) : {};
    const configured = inst.javaPath || store.get('javaPath');
    if (configured && fs.existsSync(configured)) {
      const info = await javaUtil.probe(configured);
      // 16 及以上允许用更高的（1.17 的 JSON 写 16，内置 17 就该算合格）
      const loose = Number(major) >= 16;
      if (info && (loose ? Number(info.major) >= Number(major) : Number(info.major) === Number(major))) {
        return { major, has: true, path: info.path, specified: true };
      }
    }

    const list = await javaUtil.detect();
    const fit = list.find((j) => Number(j.major) === Number(major))
      || (Number(major) >= 16
        ? [...list].filter((j) => Number(j.major) > Number(major)).sort((a, b) => Number(a.major) - Number(b.major))[0]
        : null)
      || null;
    return { major, has: !!fit, path: fit ? fit.path : '' };
  });

  ipcMain.handle('java:detect', () => javaUtil.detect());

  // 手动触发一次 Java 自动安装（启动/装加载器时也会自动走同一条链路）
  ipcMain.handle('java:auto', async (e, major) => {
    const log = (t) => { try { win.webContents.send('task:log', { id: 'java', text: t }); } catch {} };
    const report = (p, text) => { try { win.webContents.send('task:progress', { id: 'java', p, text }); } catch {} };
    const list = await javaUtil.detect();
    const want = Number(major) || 17;
    const hit = list.find((j) => Number(j.major) === want);
    if (hit) return { path: hit.path, java: list, installed: true, text: `已经有 Java ${want}` };
    // 登记成可取消任务：版本页点了「安装」后先卡在这步下 Java，
    // 这时浮窗上的取消必须真能停下来，不能弹「任务已经结束」然后照旧在下。
    const t = taskSignal('java');
    let bin;
    try {
      bin = await javaauto.ensure({ userRoot: userRoot(), major: want, detected: list, onProgress: report, onLog: log, signal: t.signal });
    } finally { t.done(); }
    return { path: bin, java: await javaUtil.detect(), installed: true, text: `Java ${want} 已安装` };
  });
  // 选择面板用的完整清单：内置 / 已解压 / 系统 / 手动导入
  ipcMain.handle('java:list', async () => {
    const data = await javart.listAll({ userRoot: userRoot(), imported: store.get('importedJava', []) });
    return { ...data, selected: store.get('javaPath') || '' };
  });

  // 装某个大版本：已经解压过就直接返回，没装就解内置包 / 下载
  ipcMain.handle('java:install', async (e, major) => {
    const log = (t) => { try { win.webContents.send('task:log', { id: 'java', text: t }); } catch {} };
    const report = (p, text) => { try { win.webContents.send('task:progress', { id: 'java', p, text }); } catch {} };
    const want = Number(major) || 17;
    const list = await javaUtil.detect();
    const ready = javart.launcherInstalled(userRoot()).find((i) => i.major === want)
      || list.find((j) => Number(j.major) === want);
    if (ready) return { path: ready.path, major: want, installed: true, text: `Java ${want} 已就绪` };
    const t = taskSignal('java');
    let bin;
    try {
      bin = await javaauto.ensure({ userRoot: userRoot(), major: want, detected: list, onProgress: report, onLog: log, signal: t.signal });
    } finally { t.done(); }
    return { path: bin, major: want, installed: true, java: await javaUtil.detect(), text: `Java ${want} 已安装` };
  });

  // 直接导入一个本机 java.exe
  ipcMain.handle('java:import', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择 java 可执行文件',
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'java', extensions: ['exe'] }] : [],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const info = await javaUtil.probe(r.filePaths[0]);
    if (!info) throw new Error('这个文件不是有效的 Java（执行 -version 没读到版本号）');
    const list = store.get('importedJava', []).filter((j) => j.path !== info.path);
    list.unshift({ path: info.path, major: info.major, version: info.version, vendor: info.vendor, name: path.basename(info.path) });
    store.set('importedJava', list.slice(0, 20));
    return info;
  });

  ipcMain.handle('app:openUrl', (e, url) => {
    const u = String(url || '');
    if (!/^https?:\/\//i.test(u)) return false;
    shell.openExternal(u);
    return true;
  });

  // 手动重建皮肤资源包：不用启动游戏，立刻写、立刻回报路径与字节数
  ipcMain.handle('skin:pack', () => {
    const acc = accounts().find((a) => a.id === store.get('selectedAccount'));
    const inst = store.get('selectedInstance');
    const png = acc && acc.skin ? fs.readFileSync(acc.skin) : null;
    if (!png) throw new Error('当前账号还没有皮肤文件，先换一张皮肤');
    const roots = inst
      ? (store.get('versionIsolation') ? [instanceDir(inst), gameDir()] : [gameDir(), instanceDir(inst)])
      : [gameDir()];
    const out = [];
    for (const root of roots) {
      if (out.some((x) => x.dir === root)) continue;
      try {
        const r = skinpack.ensure(root, png);
        out.push({ dir: root, ok: true, path: r.path, size: r.size, entries: r.entries, options: r.options, optionsCreated: r.optionsCreated });
      } catch (e) {
        out.push({ dir: root, ok: false, error: e.message });
      }
    }
    return out;
  });

  // 皮肤诊断：把两条链路的日志尾部摊给用户看，不用再去翻文件夹
  ipcMain.handle('skin:diag', async () => {
    const readTail = (file, n = 120) => {
      try {
        if (!fs.existsSync(file)) return null;
        const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
        return { path: file, size: fs.statSync(file).size, lines: lines.slice(-n).filter(Boolean) };
      } catch (e) { return { path: file, error: e.message, lines: [] }; }
    };
    const skinFile = path.join(userRoot(), 'logs', 'skin-latest.log');
    const acc = accounts().find((a) => a.id === store.get('selectedAccount'));
    const inst = store.get('selectedInstance');
    const gd = store.get('versionIsolation') ? instanceDir(inst) : gameDir();
    // 资源包兜底有没有真的落地：两个候选目录都查（包在不在、options.txt 里启用没启用）
    const packs = [];
    for (const root of [instanceDir(inst), gameDir()]) {
      if (packs.some((x) => x.dir === root)) continue;
      const optPath = path.join(root, 'options.txt');
      const packFile = path.join(root, 'resourcepacks', 'AEL-Skin.zip');
      let line = null;
      try {
        if (fs.existsSync(optPath)) {
          line = fs.readFileSync(optPath, 'utf8').split(/\r?\n/).find((l) => l.startsWith('resourcePacks:')) || '（有 options.txt，但没有 resourcePacks 行）';
        } else line = '（没有 options.txt）';
      } catch (e) { line = '读取失败：' + e.message; }
      const exists = fs.existsSync(packFile);
      let size = 0;
      try { if (exists) size = fs.statSync(packFile).size; } catch {}
      const enabled = typeof line === 'string' && line.includes('AEL-Skin.zip');
      packs.push({ dir: root, path: packFile, exists, size, enabled, options: line, optionsPath: optPath });
    }
    const candidates = [
      path.join(gd, 'authlib-injector.log'),
      path.join(gameDir(), 'authlib-injector.log'),
      path.join(instanceDir(inst), 'authlib-injector.log'),
    ];
    let authlib = null;
    for (const c of candidates) {
      if (fs.existsSync(c)) { authlib = readTail(c, 200); break; }
    }
    // 启动日志里有 JVM 的 stderr，authlib-injector 的 "Authentication server"、
    // 类没 patch 上之类的输出都在里面，比单独那个 log 文件更可靠
    const launchLog = readTail(path.join(userRoot(), 'logs', 'launch-latest.log'), 600);
    const pick = /\b(authlib|agent|javaagent|Authentication server|Exception|ERROR|WARN|FATAL|patch|ClassNotFound)\b/i;
    const launchHits = (launchLog && launchLog.lines ? launchLog.lines : []).filter((l) => pick.test(l)).slice(-40);
    return {
      skin: readTail(skinFile, 120),
      authlib,
      account: acc ? { name: acc.name, uuid: String(acc.uuid).replace(/-/g, ''), skinPath: acc.skinPath || null, hasSkin: !!(acc.skinPath && fs.existsSync(acc.skinPath)), variant: acc.variant || 'classic' } : null,
      plugins: path.join(userRoot(), 'plugins', 'authlib-injector.jar'),
      pluginsExists: fs.existsSync(path.join(userRoot(), 'plugins', 'authlib-injector.jar')),
      gameDir: gd,
      packs,
      launch: { path: launchLog ? launchLog.path : null, lines: launchHits },
    };
  });

  // 手动还原被临时改掉的输入法热键（比如启动器被强杀，守护进程没来得及写完）
  ipcMain.handle('ime:restore', async () => {
    if (process.platform !== 'win32') return false;
    return inputFix.restore({ dir: path.join(userRoot(), 'cache') });
  });

  // 立即关闭 Ctrl+空格 中英切换（不启动游戏，改完就走）
  ipcMain.handle('ime:state', () => {
    const backup = path.join(userRoot(), 'cache', 'ime-hotkey-backup.json');
    return { applied: fs.existsSync(backup), backupPath: backup };
  });

  ipcMain.handle('ime:apply', async () => {
    if (process.platform !== 'win32') return false;
    return inputFix.apply({ dir: path.join(userRoot(), 'cache') });
  });

  // 切换全局默认 Java；path 传空 = 自动选择
  ipcMain.handle('java:select', (e, target) => {
    const p = target || '';
    if (p && !fs.existsSync(p)) throw new Error('这个 Java 路径已经不存在了');
    store.set('javaPath', p);
    return { javaPath: p };
  });

  // 只给某个实例换 Java（在实例的 ael.json 里存，优先级高于全局）
  ipcMain.handle('instance:setJava', (e, { id, path: javaPath }) => {
    const p = path.join(gameDir(), 'versions', id, 'ael.json');
    if (!fs.existsSync(p)) throw new Error('实例不存在');
    const meta = JSON.parse(fs.readFileSync(p, 'utf8'));
    fs.writeFileSync(p, JSON.stringify({ ...meta, javaPath: javaPath || '' }, null, 2));
    return { id, ...meta, javaPath: javaPath || '' };
  });

  ipcMain.handle('java:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择 java 可执行文件',
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'java', extensions: ['exe'] }] : [],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const info = await javaUtil.probe(r.filePaths[0]);
    if (!info) throw new Error('这个文件不是有效的 Java');
    return info;
  });

  // 启动
  // 状态机：idle → launching（点了就亮，转圈）→ running（游戏窗口出来了）→ idle（进程退出）
  // 以前点一下按钮立刻变回原样，玩家以为没反应，只能再点一次
  ipcMain.handle('launch:start', async (e, instanceId) => {
    try {
      return await doLaunch(instanceId);
    } catch (err) {
      publishLaunchState({ state: 'idle' });
      throw err;
    }
  });

  ipcMain.handle('launch:state', async () => launchState || { state: 'idle' });

  async function doLaunch(instanceId) {
    // 启动日志实时落盘：诊断面板要能直接看到 JVM 与注入器的输出（
    // authlib-injector 会把 "Authentication server"、patch 失败等写到 stdout）
    const launchLogFile = path.join(userRoot(), 'logs', 'launch-latest.log');
    try { fs.mkdirSync(path.dirname(launchLogFile), { recursive: true }); fs.writeFileSync(launchLogFile, ''); } catch {}
    let pendingLog = [];
    let flushTimer = null;
    const flushLog = () => {
      flushTimer = null;
      if (!pendingLog.length) return;
      try { fs.appendFileSync(launchLogFile, pendingLog.join('\n') + '\n'); } catch {}
      pendingLog = [];
    };
    // 启动过程中挂一个观察者：从 JVM 输出里判断游戏窗口到底出来没有
    let logTail = null;
    // 静默失败的守门人：令牌不对时游戏照样启动、单机照常玩，只有进服务器才会被踢
    // 「Failed to verify username」。玩家不会想到是令牌，只会觉得联机有毛病 — 这里主动说。
    const AUTH_WARN_RE = /Failed to verify username|Invalid session|Invalid token|User not authenticated|Failed to login: Invalid|authentication servers? (are )?down/i;
    let authWarned = false;
    let authAccountType = ''; // 在下面确定账号后再填，避免 log() 早于 acc 初始化就报 TDZ
    const log = (t) => {
      if (!authWarned && authAccountType === 'microsoft' && AUTH_WARN_RE.test(String(t))) {
        authWarned = true;
        try { win.webContents.send('launch:authwarn', { line: String(t).slice(0, 400) }); } catch {}
      }
      try { win.webContents.send('launch:log', { text: t }); } catch {}
      if (logTail) { try { logTail(t); } catch {} }
      pendingLog.push(`[${new Date().toISOString()}] ${t}`);
      if (!flushTimer) flushTimer = setTimeout(flushLog, 400);
    };
    const id = instanceId || store.get('selectedInstance');
    if (!id) throw new Error('请先选择一个实例');
    // 点了就先亮起来：鉴权、找 Java、解 natives 都在这一段，可能要好几秒
    publishLaunchState({ state: 'launching', instanceId: id, pid: 0 });
    const instMeta = readInstances().find((i) => i.id === id) || {};
    // 账号解析：实例绑了账号就用它，绑的账号被删了/没绑就用「当前选中的」。
    // 全程只用这个 acc 对象，不再混用 selectedAccount，避免正版/离线参数串到一起。
    const instAccId = instMeta.accountId || '';
    let acc = instAccId ? accounts().find((a) => a.id === instAccId) : null;
    if (!acc) {
      const fallback = accounts().find((a) => a.id === store.get('selectedAccount')) || accounts()[0] || null;
      if (instAccId && fallback) log(`这个实例原本绑的账号已经不存在了，改用「${fallback.name}」启动（可以到实例设置里重新指定）`);
      acc = fallback;
    }
    authAccountType = acc ? acc.type : '';
    if (!acc) throw new Error('请先添加或选择一个账号');
    log(`账号：${acc.name}（${acc.type === 'microsoft' ? '微软正版' : '离线'}）`);
    if (acc.type === 'microsoft') {
      if (acc._locked) throw new Error(LOCKED_MSG);
      try {
        // 启动前真去验一次：刷新令牌 + 问 profile。三种常见情况分别给一句能照做的话，
        // 不要等玩家进服务器被踢「Failed to verify username」才发现
        acc = await auth.ensurePlayable(acc);
        saveAccounts(accounts().map((a) => (a.id === acc.id ? acc : a)));
      } catch (err) {
        const kind = err && err.kind;
        if (kind === 'no-game') {
          throw new Error('这个微软账号没有购买 Minecraft: Java Edition：正版启动需要拥有游戏。换一个有游戏的账号，或者用离线账号玩（离线能单机，但进不了正版服务器）。');
        }
        if (kind === 'relogin') {
          throw new Error('微软登录凭据失效了，需要重新登录一次（改过密码、超过 90 天没用、或者在别处撤销过授权都会这样）。到「账号管理」重新登录，存档和设置都不受影响。');
        }
        if (kind === 'network') {
          throw new Error('连不上微软登录服务器，暂时没法验证这个账号：检查网络（或代理）后再启动。离线账号不受影响。');
        }
        throw new Error('启动前的账号检查没通过：' + (err.message || err));
      }
    }

    let ygg = null;
    let keepYgg = false;
    let jvmFromSkin = [];
    // 有注入器时用 msa：authlib-injector 自己也会把 mojang 改成 msa，
    // 这里提前写成 msa 只是少一次参数改写；没有注入器时保持 mojang，避免客户端去请求微软接口
    let useMsa = false;
    if (acc.type === 'offline') {
      const png = normalizeSkinFile(acc);
      const dims = (() => {
        try {
          if (png && png.length > 24 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47) {
            return `${png.readUInt32BE(16)}×${png.readUInt32BE(20)}`;
          }
        } catch {}
        return '未知';
      })();
      const cape = acc.capePath && fs.existsSync(acc.capePath) ? fs.readFileSync(acc.capePath) : null;

      // 皮肤链路单独记一份日志：谁请求了什么、纹理有没有被取走，一眼能看出来
      const skinLogFile = path.join(userRoot(), 'logs', 'skin-latest.log');
      try { fs.mkdirSync(path.dirname(skinLogFile), { recursive: true }); fs.writeFileSync(skinLogFile, ''); } catch {}
      const skinLog = (t) => {
        try { fs.appendFileSync(skinLogFile, `[${new Date().toISOString()}] ${t}\n`); } catch {}
        log('[skin] ' + t);
      };
      try {
        ygg = await skinCore.startYggdrasil({ uuid: acc.uuid, username: acc.name, skin: png, cape, variant: acc.variant, onLog: skinLog });
        skinLog(`本地 Yggdrasil 已监听 ${ygg.url}，账号 ${acc.name} / ${String(acc.uuid).replace(/-/g, '')}`);
        skinLog(`送去游戏的皮肤：${dims}${dims === '64×64' || dims === '64×32' ? '（原版可识别）' : '（原版只认 64×64，可能会被忽略）'}`);
        // 兜底：把皮肤写成本地资源包，注入不生效时也能看到自己的皮肤。
        // 两个候选目录都写：版本隔离开关、实例 id 与游戏实际 cwd 三者只要对不上，
        // 包就会落在游戏读不到的目录里（上一版就是这么“写成功但没生效”的）
        if (!png) {
          // 皮肤图片读不到：界面上已经标红「皮肤文件缺失」，这里再刷两行同样的错只是噪音
          skinLog('没有可用的皮肤图片，跳过资源包写入（界面已提示皮肤缺失）');
        } else {
          try {
            const targets = [instanceDir(id), gameDir()];
            for (const root of targets) {
              try {
                const r = skinpack.ensure(root, png);
                skinLog(`本地皮肤资源包 → ${r.path}（${r.size} 字节 / ${r.entries} 项，options.txt ${r.optionsCreated ? '新建' : '已更新'}）`);
              } catch (err) {
                skinLog(`本地皮肤资源包写入失败（${root}）：${err.message}`);
              }
            }
          } catch (err) {
            skinLog('本地皮肤资源包处理失败：' + err.message);
          }
        }
        // 40 秒后自检：一次 profile 请求都没有，说明注入器可能没拦住客户端。
        // 两个前提：① 真的设了自定义皮肤（没设皮肤本来就不必发请求）；
        //          ② 版本是 1.17+（1.16.5 及更早的离线客户端根本不发 profile 请求，
        //             皮肤靠的是 AEL-Skin.zip 资源包，这时报“注入器没拦住”是指向错了）
        const mcVer = String(instMeta.version || '');
        const mcMinor = (mcVer.match(/^1\.(\d+)/) || [])[1];
        const packOnly = mcMinor !== undefined && Number(mcMinor) <= 16;
        const watchSkin = !!(png && acc.skinPath && !isBundledSkinPath(acc.skinPath));
        if (watchSkin && packOnly) {
          skinLog(`${mcVer} 的离线客户端不发 profile 请求，皮肤走本地资源包，跳过注入自检`);
        } else if (watchSkin) {
          setTimeout(() => {
            try {
              const n = ygg.hits();
              if (n) skinLog(`游戏已请求 profile ${n} 次，皮肤信息已下发`);
              else skinLog('40 秒内没有收到 profile 请求：注入器可能没拦住客户端，也可能这一版靠资源包就够了（设置页 → 全局游戏设置 → 皮肤诊断 可看注入器日志）');
            } catch {}
          }, 40000);
        }
        const jar = await skinCore.ensureAuthlibInjector(path.join(userRoot(), 'plugins'), log);
        if (jar && fs.existsSync(jar)) {
          // 注意：spawn 不经过 shell，引号会原样传给 JVM 导致“Error opening zip file”，这里不能加引号
          // 参数就这两条：FCL 能用的最小组合里没有 prefetched，多塞一条反而可能让注入器
          // 跳过 metadata 请求（早期版本还会因为解不开 base64 直接初始化失败）
          jvmFromSkin = [
            `-javaagent:${jar}=${ygg.url}`,
            '-Dauthlibinjector.side=client',
            '-Dauthlibinjector.debug=verbose',
          ];
          useMsa = true;
          skinLog(`注入参数：-javaagent:${jar}=${ygg.url}`);
        } else {
          log('没有可用的 authlib-injector，本次跳过离线皮肤注入，游戏照常启动');
        }
      } catch (err) {
        log('离线皮肤注入失败：' + err.message);
      }
    }

    try {
      const meta = readInstances().find((i) => i.id === id) || {};
      const res = await launcher.launch({
        id,
        dir: gameDir(),
        gameDirectory: (store.get('versionIsolation') || isModpackInstance(id)) ? instanceDir(id) : gameDir(),
        javaPath: meta.javaPath || store.get('javaPath'),
        maxMemory: store.get('maxMemory'),
        account: {
          name: acc.name,
          uuid: acc.uuid.replace(/-/g, ''),
          type: acc.type,
          accessToken: acc.type === 'microsoft' ? acc.accessToken : '0',
          clientId: acc.type === 'microsoft' ? (acc.clientId || '') : '',
          xuid: acc.type === 'microsoft' ? (acc.xuid || '') : '',
        },
        jvmFromSkin,
        userType: useMsa ? 'msa' : undefined,
        userRoot: userRoot(),
        onProgress: (p, text) => { try { win.webContents.send('launch:progress', { p, text }); } catch {} },
        onLog: log,
      });
      // 窗口出现的判定：GL 上下文建好、窗口创建、声音引擎起来，任何一条都算
      // （原版 1.13+ 一定会打 "Backend library: LWJGL" 和 "Created: … minecraft window"）
      let windowSeen = false;
      let watchdog = null;
      const markRunning = () => {
        if (windowSeen) return;
        windowSeen = true;
        if (watchdog) clearTimeout(watchdog);
        logTail = null;
        publishLaunchState({ state: 'running', instanceId: id, pid: res.pid });
      };
      const WIN_RE = /(Backend library: LWJGL|minecraft window|Sound engine started|OpenAL initialized)/i;
      logTail = (t) => { if (WIN_RE.test(t)) markRunning(); };
      // 兜底：有些加载器/整合包不打印这几行，进程活着 90 秒就当窗口已经出来了
      watchdog = setTimeout(() => {
        try { if (res.process.exitCode === null) markRunning(); } catch {}
      }, 90000);

      // 本地 Yggdrasil 必须活到游戏进程结束：authlib-injector 是 JVM 起来之后
      // 才去拉 metadata 的，spawn 完就关服务会直接 Connection refused
      try {
        res.process.once('close', () => { try { if (ygg) ygg.close(); } catch {} });
      } catch {}

      // 游戏进程非正常退出：把最后几十行日志甩给界面，别只默默消失
      try {
        res.process.once('exit', (code) => {
          if (watchdog) clearTimeout(watchdog);
          logTail = null;
          flushLog();
          // 玩家关掉游戏窗口也是走这里：按钮回到「启动」
          publishLaunchState({ state: 'idle', instanceId: id, pid: res.pid, code, wasRunning: windowSeen });
          try {
            fs.appendFileSync(launchLogFile, `\n=== 退出码 ${code} ===\n启动命令：${res.args.join(' ')}\n\n${res.tail()}\n`);
          } catch {}
          // 只有「从头到尾没见到窗口」才算启动失败。玩家从主菜单里关掉游戏、
          // 或者直接 kill 掉，也常常是非 0 退出码，那不该弹一整屏 Java 堆栈
          if (code !== 0 && !windowSeen) {
            let diagnosis = null;
            try {
              diagnosis = human.diagnose({
                code,
                tail: res.tail(),
                dirs: [path.join(gameDir(), 'crash-reports'), path.join(instanceDir(id), 'crash-reports')],
                memory: store.get('maxMemory'),
                logFile: launchLogFile,
              });
            } catch (err) { log('崩溃诊断失败：' + err.message); }
            try { win.webContents.send('launch:crash', { code, tail: res.tail(), diagnosis }); } catch {}
          }
        });
        res.process.once('error', (err) => {
          if (watchdog) clearTimeout(watchdog);
          logTail = null;
          publishLaunchState({ state: 'idle', instanceId: id, code: -1 });
          try {
            const diagnosis = human.diagnose({
              code: -1,
              tail: 'JVM 启动失败：' + err.message,
              dirs: [path.join(gameDir(), 'crash-reports'), path.join(instanceDir(id), 'crash-reports')],
              memory: store.get('maxMemory'),
              logFile: launchLogFile,
            });
            win.webContents.send('launch:crash', { code: -1, tail: 'JVM 启动失败：' + err.message, diagnosis });
          } catch {}
        });
      } catch {}
      keepYgg = true;

      // 启动器这边主动让出焦点，并把游戏窗口的输入法解绑：
      // 不然中文输入法的 Ctrl+空格 会抢按键，游戏里表现为 WASD 偶尔失灵、疾跑跳不起来
      try { if (store.get('imeFix') !== false) inputFix.attach(res.pid, log, { dir: path.join(userRoot(), 'cache') }); } catch {}
      try { win.blur(); } catch {}

      return { pid: res.pid };
    } finally {
      // 没成功交给子进程时才立刻收摊，避免端口泄漏
      if (!keepYgg && ygg) { try { ygg.close(); } catch {} }
    }
  }
}

function msClientRes() { return clientid.resolve((k) => store.get(k)); }

/* ---------------- 窗口 ---------------- */

function createWindow(port) {
  const bounds = store.get('window');
  app.setAppUserModelId('cn.ael.launcher'); // Windows 任务栏/开始菜单用 exe 图标，而不是 Electron 默认

  win = new BrowserWindow({
    width: bounds.width || 1180,
    height: bounds.height || 760,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    thickFrame: true,
    show: false,
    backgroundColor: '#111418',
    icon: path.join(ASSETS, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // 从安装向导里拉起来的这一次，明确落在「开始」页，不要受任何历史路由影响。
  // 走 shell.openPath 时传不了命令行参数，所以向导会先在数据目录留一个一次性标记。
  let marker = false;
  try {
    const f = path.join(userRoot(), '.from-setup');
    if (fs.existsSync(f)) { marker = true; fs.rmSync(f, { force: true }); }
  } catch {}
  const fromSetup = process.argv.includes('--from-setup') || marker;
  win.loadURL(`http://127.0.0.1:${port}/index.html${fromSetup ? '?page=start' : ''}`);
  win.once('ready-to-show', () => win.show());

  let saveTimer = null;
  const remember = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      const b = win.getBounds();
      store.set('window', { width: b.width, height: b.height });
    }, 400);
  };
  win.on('resize', remember);
  win.on('closed', () => { win = null; });

  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

/* ---------------- 安装 / 卸载向导 ---------------- */

// 便携版 exe 会把自己解到 %TEMP% 再运行，所以「安装」= 把当前这份程序复制到目标目录。
// 卸载走同一个 exe（--uninstall），控制面板里的 UninstallString 也是它。
function registerInstallerIpc() {
  const send = (ch, payload) => { try { if (installerWin && !installerWin.isDestroyed()) installerWin.webContents.send(ch, payload); } catch {} };
  const progress = (p, text) => send('setup:progress', { p, text });

  ipcMain.handle('setup:info', () => {
    const ver = appVersion.read(ROOT);
    const src = setupWizard.exeDir();
    // 玩家如果已经装过、而且用的是内置壁纸，向导就用同一张，不要一进来像换了个软件
    let wallpaperUrl = '/assets/wallpapers/wallpaper1.png';
    try {
      const info = setupWizard.installedInfo();
      const cfgFile = path.join((info && info.dataRoot) || path.join(setupWizard.appDataHome(), 'data'), 'config.json');
      const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) || {};
      const wp = cfg.wallpaper || {};
      if (wp.type === 'builtin' && wp.id) {
        const files = fs.readdirSync(ASSETS + '/wallpapers').filter((f) => /\.(png|jpg|jpeg)$/i.test(f)).sort();
        const f = files[(Number(wp.id) || 1) - 1];
        if (f) wallpaperUrl = `/assets/wallpapers/${f}`;
      }
    } catch {}
    return {
      mode: process.argv.includes('--uninstall') ? 'uninstall' : 'install',
      version: ver.version,
      build: ver.build,
      source: src,
      target: setupWizard.defaultTarget(),
      dataRoot: path.join(setupWizard.appDataHome(), 'data'),
      appDataHome: setupWizard.appDataHome(),
      desktop: setupWizard.desktopPath(),
      startMenu: setupWizard.startMenuPath(),
      wallpaperUrl,
      needBytes: setupWizard.dirSize(src),
      // 默认安装目录还没建出来时 statfsSync 会抛（Electron 的 fs 不认不存在的路径），
      // 交给 installer.freeBytes 往上找最近的已存在目录
      freeBytes: setupWizard.freeBytes(setupWizard.defaultTarget()),
      installed: !!(setupWizard.installedInfo ? setupWizard.installedInfo() : setupWizard.installedMark()),
    };
  });

  ipcMain.handle('setup:pickDataDir', async (e, cur) => {
    const r = await dialog.showOpenDialog(installerWin, {
      title: '选择数据目录',
      defaultPath: cur || path.join(setupWizard.appDataHome(), 'data'),
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: '选这个文件夹',
    });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('setup:pickDir', async () => {
    const r = await dialog.showOpenDialog(installerWin, {
      title: '选择安装位置',
      defaultPath: setupWizard.defaultTarget(),
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: '选这个文件夹',
    });
    if (r.canceled || !r.filePaths.length) return null;
    return path.join(r.filePaths[0], 'Anvil Explorer Launcher');
  });

  ipcMain.handle('setup:start', async (e, payload = {}) => {
    const ver = appVersion.read(ROOT);
    const out = await setupWizard.install({
      target: payload.target,
      dataRoot: payload.dataRoot,
      desktopShortcut: payload.desktopShortcut !== false,
      startMenuShortcut: payload.startMenuShortcut !== false,
      language: payload.language || 'zh-CN',
      version: ver.version,
    }, progress);
    return out;
  });

  // 装完自动启动：玩家看到的是「安装页先没了，然后启动器起来」。
  // 做法是先把向导窗口藏起来（视觉上就是没了），立刻拉起装好的 exe，
  // 留 700ms 让它把进程立住，再真正销毁窗口退出。
  // 不能用「分离的 cmd + ping 等一秒」那套：这个进程退出后，那条 cmd 经常
  // 还没跑到 start 就没下文了，表现就是「页面关了，但启动器没起来」。
  ipcMain.handle('setup:launchThenQuit', async (e, exe, dataRoot) => {
    const target = exe || path.join(setupWizard.defaultTarget(), setupWizard.APP_EXE);
    // 先把向导窗口藏起来：玩家看到的是「安装页没了」，然后启动器才起来
    try { if (installerWin && !installerWin.isDestroyed()) installerWin.hide(); } catch {}
    // 首次启动落在「开始」页：不靠命令行参数（走 shell.openPath 传不了），
    // 在数据目录放一个一次性标记，启动器读到就跳开始页并删掉。
    try {
      const dr = dataRoot || (setupWizard.installedInfo() || {}).dataRoot;
      if (dr) { fs.mkdirSync(dr, { recursive: true }); fs.writeFileSync(path.join(dr, '.from-setup'), '1', 'utf8'); }
    } catch {}
    let started = false;
    try {
      if (fs.existsSync(target)) {
        // 走系统 ShellExecute：等同玩家自己双击，不产生控制台、也不受本进程退出的影响
        const r = await shell.openPath(target);
        started = !r;
      }
    } catch {}
    if (!started) {
      try {
        const child = spawn(target, ['--from-setup'], {
          detached: true, stdio: 'ignore', windowsHide: true,
          cwd: path.dirname(target), env: cleanEnvForLaunch(),
        });
        child.unref();
        started = true;
      } catch {}
    }
    setTimeout(() => {
      try { if (installerWin && !installerWin.isDestroyed()) installerWin.destroy(); } catch {}
      try { fs.rmSync(WIZ_TMP, { recursive: true, force: true }); } catch {}
      try { app.exit(0); } catch { process.exit(0); }
    }, 700);
    return { started, target };
  });

  ipcMain.handle('setup:launch', async (e, exe) => {
    const target = exe || process.execPath;
    let started = false;
    try {
      if (fs.existsSync(target)) {
        // 继承来的 PORTABLE_* 会让装好的启动器以为自己是便携版（甚至再进一次安装向导）
        const env = { ...process.env };
        for (const k of ['PORTABLE_EXECUTABLE_FILE', 'PORTABLE_EXECUTABLE_DIR', 'ELECTRON_RUN_AS_NODE']) delete env[k];
        const child = spawn(target, ['--from-setup'], { detached: true, stdio: 'ignore', cwd: path.dirname(target), env });
        child.unref();
        started = true;
      }
    } catch {}
    // spawn 失败（权限、路径、被杀软拦）就退回系统打开，至少别让「装完立即启动」什么都没发生
    if (!started) { try { await shell.openPath(target); started = true; } catch {} }
    // 给新进程一点时间把窗口建起来，再收掉向导
    setTimeout(() => { try { app.exit(0); } catch { process.exit(0); } }, 900);
    return started;
  });

  ipcMain.handle('unsetup:info', () => {
    const plan = setupWizard.uninstallPlan({ installDir: UNINST_DIR, dataRoot: UNINST_DATA });
    return { ...plan, version: appVersion.read(ROOT).version };
  });

  ipcMain.handle('unsetup:start', async (e, payload = {}) => {
    const out = await setupWizard.uninstall({
      deleteData: !!payload.deleteData,
      installDir: UNINST_DIR,
      dataRoot: UNINST_DATA,
      selfPath: UNINST_COPY ? process.execPath : null,
    }, progress);
    return out;
  });

  // 关闭向导：window.destroy() + app.exit()，不走 app.quit() 那套优雅退出
  // （向导模式没有 store、没有 httpServer 的收尾要等，quit 有时会被残留句柄拖住）
  const quitWizard = () => {
    // 卸载时「删安装目录」必须等我们退出：这里先起清理批处理，再关窗口退出
    try { setupWizard.spawnCleanup(); } catch {}
    try { if (installerWin && !installerWin.isDestroyed()) installerWin.destroy(); } catch {}
    // 向导的 Chromium 目录是临时搭的，窗口没了就一起带走
    try { fs.rmSync(WIZ_TMP, { recursive: true, force: true }); } catch {}
    setTimeout(() => { try { app.exit(0); } catch { process.exit(0); } }, 60);
  };
  ipcMain.handle('setup:quit', () => { quitWizard(); return true; });
  ipcMain.on('setup:quit', () => quitWizard());
  ipcMain.on('setup:minimize', () => { try { if (installerWin) installerWin.minimize(); } catch {} });
}

let installerWin = null;
async function startInstallerWindow(mode) {
  registerInstallerIpc();
  const port = await startHttpServer();
  installerWin = new BrowserWindow({
    width: 880,
    height: 620,
    resizable: false,
    frame: false,
    thickFrame: true,
    show: false,
    backgroundColor: '#111418',
    icon: path.join(ASSETS, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload-install.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  installerWin.loadURL(`http://127.0.0.1:${port}/install.html?mode=${mode}`);
  installerWin.once('ready-to-show', () => { installerWin.show(); installerWin.focus(); });
  installerWin.on('closed', () => {
    installerWin = null;
    if (httpServer) { try { httpServer.close(); } catch {} }
  });
}

/** --uninstall --quiet：不开窗口、不建 store，直接删。数据默认保留，加 --purge-data 才删存档。 */
async function silentUninstall() {
  const purge = process.argv.includes('--purge-data') || process.argv.includes('--purge');
  try {
    await setupWizard.uninstall({
      deleteData: purge, installDir: UNINST_DIR, dataRoot: UNINST_DATA,
      selfPath: UNINST_COPY ? process.execPath : null,
    }, () => {});
  } catch (e) {
    console.error('[ael] 静默卸载失败：' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  }
  // 安装目录要等进程退出才能删
  try { setupWizard.spawnCleanup(); } catch {}
  setTimeout(() => app.quit(), 300);
}

app.whenReady().then(async () => {
  // 安装 / 卸载模式：不建 store、不碰数据目录，只跑向导
  const argv = process.argv.slice(1);
  // 「安装包」= 文件名带 Setup 的便携版 exe。双击它走向导；
  // 普通便携版、已经装好的那份都不会进这里。
  const portableFile = process.env.PORTABLE_EXECUTABLE_FILE || '';
  // 还有个坑：从向导里用 shell.openPath 拉起启动器时，子进程会继承我们的环境变量，
  // PORTABLE_EXECUTABLE_FILE 仍然指着 AEL-<版本>-Setup.exe。只看文件名的话，装好的
  // 启动器会以为自己是安装包，于是又开一份安装向导。
  // 已经装好（exe 旁边有 install.json）就永远不是安装包。
  let installedHere = false;
  try { installedHere = !!setupWizard.installedInfo(); } catch {}
  const isSetupExe = !installedHere && /setup/i.test(path.basename(portableFile));
  if (argv.includes('--uninstall')) {
    // 卸载的执行体就是我们自己（安装目录里的 exe）。真正的目录清理放到
    // 「向导关掉、进程退出之后」由一段隐藏批处理做，见 spawnCleanup()。
    // 控制面板里的 QuietUninstallString 带 --quiet：静默卸载，不弹窗口
    if (argv.includes('--quiet')) return silentUninstall();
    return startInstallerWindow('uninstall');
  }
  if (argv.includes('--setup') || isSetupExe) return startInstallerWindow('install');
  try { cleanLegacyChromium(); } catch {}
  store = new Store(path.join(userRoot(), 'config.json'), DEFAULTS);
  fs.mkdirSync(path.join(userRoot(), 'media'), { recursive: true });
  // 修好 offlineUuid 之后，旧账号库里的错误 UUID 必须一起改过来
  try { normalizeMediaPaths(); } catch (e) { console.log('[ael] 皮肤路径整理失败：' + e.message); }
  try {
    const moved = uuidMigrate.run({ accounts, saveAccounts, offlineUuid, gameDir });
    if (moved) console.log(`[ael] 离线 UUID 迁移：改名 ${moved} 个玩家数据文件`);
  } catch (e) { console.log('[ael] UUID 迁移失败：' + e.message); }
  registerIpc();
  const port = await startHttpServer();
  createWindow(port);
});

app.on('window-all-closed', async () => {
  if (httpServer) httpServer.close();
  try { await terracotta.shutdown(); } catch {}
  app.quit();
});
