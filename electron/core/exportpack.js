'use strict';

// 整合包导出
//
// 把某个实例现有的东西（模组 / 配置 / 资源包 / 光影 / 存档）打成一个**标准**整合包，
// 别的启动器（Prism、Modrinth App、FCL、CurseForge）都能直接导入：
//
//   .mrpack      Modrinth 标准：modrinth.index.json + overrides/
//   CurseForge   manifest.json + overrides/
//
// 只在包内放文件、不写下载链接 —— 我们不知道这些 jar 是从哪个项目下的，
// 与其瞎猜一堆 URL，不如整个塞进 overrides，任何启动器都认，而且离线也能装。
// 装的时候唯一的额外成本是包体积大一点。

const fs = require('fs');
const path = require('path');
const { ZipWriter } = require('./zipwriter');

const MODS = 'mods';
const CONFIG_DIRS = ['config', 'defaultconfigs'];
const PACK_DIRS = ['resourcepacks', 'shaderpacks'];
const SAVES = 'saves';

// 这些是"游戏本体/缓存"，不属于整合包内容
const NEVER = new Set([
  'versions', 'logs', 'crash-reports', 'screenshots', '.cache', '.mixin.out',
  'downloads', 'assets', 'libraries', 'runtime', 'natives', 'backups', 'journeymap',
]);

const LOADER_KEY = {
  fabric: 'fabric-loader',
  quilt: 'quilt-loader',
  forge: 'forge',
  neoforge: 'neoforge',
};

function sizeOf(p) {
  try {
    const st = fs.statSync(p);
    if (!st.isDirectory()) return st.size;
    let n = 0;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) n += sizeOf(path.join(p, e.name));
    return n;
  } catch { return 0; }
}

function walk(dir, base = '') {
  const out = [];
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    const abs = path.join(dir, e.name);
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(abs, rel));
    else if (e.isFile()) out.push({ abs, rel, size: (() => { try { return fs.statSync(abs).size; } catch { return 0; } })() });
  }
  return out;
}

function listMods(root) {
  const dir = path.join(root, MODS);
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return list
    .filter((e) => e.isFile() && /\.jar(\.disabled)?$/i.test(e.name))
    .map((e) => {
      const abs = path.join(dir, e.name);
      return { name: e.name, abs, size: sizeOf(abs), enabled: !/\.disabled$/i.test(e.name) };
    });
}

function listWorlds(root) {
  const dir = path.join(root, SAVES);
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return list
    .filter((e) => e.isDirectory())
    .map((e) => {
      const abs = path.join(dir, e.name);
      let mtime = 0;
      try {
        const st = fs.statSync(path.join(abs, 'level.dat'));
        mtime = st.mtimeMs;
      } catch {
        try { mtime = fs.statSync(abs).mtimeMs; } catch {}
      }
      return { name: e.name, path: abs, size: sizeOf(abs), mtime };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

function countDir(root, dir) {
  const p = path.join(root, dir);
  if (!fs.existsSync(p)) return { count: 0, size: 0 };
  const files = walk(p);
  return { count: files.length, size: files.reduce((n, f) => n + f.size, 0) };
}

/**
 * 导出前的只读盘点：给 UI 显示"这个实例里有什么、大概多大"。
 */
function inspect(root) {
  const mods = listMods(root);
  const worlds = listWorlds(root);
  const packDirs = PACK_DIRS.map((d) => ({ name: d, ...countDir(root, d) }));
  const cfg = CONFIG_DIRS.reduce((a, d) => {
    const c = countDir(root, d);
    return { count: a.count + c.count, size: a.size + c.size };
  }, { count: 0, size: 0 });

  return {
    root,
    exists: fs.existsSync(root),
    mods: { count: mods.length, size: mods.reduce((n, m) => n + m.size, 0), disabled: mods.filter((m) => !m.enabled).length },
    config: cfg,
    resourcepacks: packDirs[0],
    shaderpacks: packDirs[1],
    worlds: worlds.map((w) => ({ name: w.name, size: w.size, mtime: w.mtime })),
  };
}

/**
 * 实例元数据里的版本号偶尔是拼出来的 id（fabric-loader-0.15.11-1.20.1），
 * 直接写进 mrpack 的 dependencies.minecraft 会让别人的启动器找不到版本。
 */
function cleanGameVersion(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  let m;
  if ((m = s.match(/^(?:fabric|quilt)-loader-[\w.]+-(.+)$/))) return m[1];
  if ((m = s.match(/^neoforge-([\w.]+)$/))) return '';
  if ((m = s.match(/^(.+?)-(?:forge|neoforge)-[\w.]+$/i))) return m[1];
  return s;
}

function safeName(s) {
  return String(s || '').replace(/[\\/:*?"<>|]/g, '_').trim() || '整合包';
}

/**
 * 导出整合包。
 *
 * @param {object} o
 *   root        实例的游戏目录（模组、config 就在这下面）
 *   name        包名
 *   packVersion 包版本（1.0.0）
 *   gameVersion Minecraft 版本，必填
 *   loader / loaderVersion
 *   format      'mrpack' | 'curseforge'
 *   outFile     目标路径
 *   include     { mods, config, resourcepacks, shaderpacks, worlds, worldNames }
 */
async function exportPack(o) {
  const onProgress = o.onProgress || (() => {});
  const onLog = o.onLog || (() => {});
  const root = o.root;
  const include = o.include || {};
  const format = o.format === 'curseforge' ? 'curseforge' : 'mrpack';

  const gv = cleanGameVersion(o.gameVersion);
  if (!gv) throw new Error('这个实例没有 Minecraft 版本信息，导不了');
  if (!fs.existsSync(root)) throw new Error('实例目录不存在：' + root);

  // ---- 收集要进包的条目 ----
  const items = [];   // {abs, rel}
  const pushDir = (dir) => {
    const p = path.join(root, dir);
    if (!fs.existsSync(p)) return 0;
    const files = walk(p, dir);   // 第二个参数是前缀，不然 config/x.toml 会被写成一层的 x.toml
    for (const f of files) items.push({ abs: f.abs, rel: f.rel });
    return files.length;
  };

  if (include.mods !== false) {
    const mods = listMods(root).filter((m) => m.enabled);
    for (const m of mods) items.push({ abs: m.abs, rel: `${MODS}/${m.name}` });
    if (mods.length) onLog(`模组 ${mods.length} 个`);
  }
  if (include.config) {
    let n = 0;
    for (const d of CONFIG_DIRS) n += pushDir(d);
    if (n) onLog(`配置文件 ${n} 个`);
  }
  if (include.resourcepacks) {
    const n = pushDir('resourcepacks');
    if (n) onLog(`资源包文件 ${n} 个`);
  }
  if (include.shaderpacks) {
    const n = pushDir('shaderpacks');
    if (n) onLog(`光影文件 ${n} 个`);
  }
  if (include.worlds) {
    const all = listWorlds(root);
    const pick = Array.isArray(include.worldNames)
      ? all.filter((w) => include.worldNames.includes(w.name))
      : all;
    if (!pick.length) throw new Error('没选世界：勾上存档但一个世界都没选');
    let n = 0;
    for (const w of pick) {
      const files = walk(w.path);
      for (const f of files) items.push({ abs: f.abs, rel: `${SAVES}/${w.name}/${f.rel}` });
      n += files.length;
    }
    if (pick.length) onLog(`存档 ${pick.length} 个（${n} 个文件）`);
  }

  if (!items.length) throw new Error('没有可导出的文件，至少勾上模组或者存档');

  const totalBytes = items.reduce((n, i) => { try { return n + fs.statSync(i.abs).size; } catch { return n; } }, 0);

  // ---- 元数据 ----
  const packName = o.name || path.basename(root);
  const packVersion = o.packVersion || '1.0.0';
  const loader = o.loader && o.loader !== 'vanilla' ? o.loader : '';
  const loaderVersion = o.loaderVersion || '';

  let metaName;
  let metaBody;
  if (format === 'mrpack') {
    const deps = { minecraft: gv };
    if (loader && LOADER_KEY[loader] && loaderVersion) deps[LOADER_KEY[loader]] = loaderVersion;
    metaName = 'modrinth.index.json';
    metaBody = JSON.stringify({
      formatVersion: 1,
      game: 'minecraft',
      versionId: packVersion,
      name: packName,
      summary: `${packName} · ${gv}${loader ? ' / ' + loader + (loaderVersion ? ' ' + loaderVersion : '') : ''}`,
      files: [],
      dependencies: deps,
    }, null, 2);
  } else {
    metaName = 'manifest.json';
    metaBody = JSON.stringify({
      minecraft: {
        version: gv,
        modLoaders: loader && loaderVersion ? [{ id: `${loader}-${loaderVersion}`, primary: true }] : [],
      },
      manifestType: 'minecraftModpack',
      manifestVersion: 1,
      name: packName,
      version: packVersion,
      author: 'STARFIELD STUDIO',
      files: [],
      overrides: 'overrides',
    }, null, 2);
  }

  // ---- 写包 ----
  const zip = new ZipWriter(o.outFile);
  await zip.addBuffer(metaName, metaBody);
  // 包里除了元数据和 overrides 什么都不放：多余文件有的启动器会当成杂物警告

  let done = 0;
  let bytes = 0;
  for (const it of items) {
    await zip.addFile(`overrides/${it.rel}`, it.abs);
    done++;
    try { bytes += fs.statSync(it.abs).size; } catch {}
    if (done % 3 === 0 || done === items.length) {
      onProgress(done / items.length, `打包 ${done}/${items.length}（${(bytes / 1048576).toFixed(0)} MB）`);
    }
  }
  const count = await zip.close();
  onProgress(1, '打包完成');

  const st = fs.statSync(o.outFile);
  return {
    file: o.outFile,
    format,
    entries: count,
    bytes: st.size,
    totalBytes,
    name: packName,
    packVersion,
    gameVersion: gv,
    loader,
    loaderVersion,
    mods: items.filter((i) => i.rel.startsWith(MODS + '/')).length,
    worlds: new Set(items.filter((i) => i.rel.startsWith(SAVES + '/')).map((i) => i.rel.split('/')[1])).size,
  };
}

/** 给 UI 用的默认文件名 */
function defaultFileName(name, packVersion, format) {
  const base = safeName(name);
  return format === 'curseforge'
    ? `${base}-${packVersion || '1.0.0'}.zip`
    : `${base}-${packVersion || '1.0.0'}.mrpack`;
}

module.exports = { inspect, exportPack, listWorlds, listMods, defaultFileName };
