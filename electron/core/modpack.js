// 整合包安装：Modrinth .mrpack 与普通 zip（解压型）
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const net = require('./net');
const installer = require('./install');
const loaders = require('./loaders');

const KIND_DIR = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };

function safeJoin(base, rel) {
  const target = path.normalize(path.join(base, rel));
  if (!target.startsWith(path.normalize(base))) throw new Error(`整合包里包含非法路径：${rel}`);
  return target;
}

/** 读 .mrpack 的 modrinth.index.json */
function readIndex(zip) {
  const entry = zip.getEntry('modrinth.index.json');
  if (!entry) return null;
  return JSON.parse(entry.getData().toString('utf8'));
}

/** 从 index 的 dependencies 推断加载器 */
function depsOf(index) {
  const d = index.dependencies || {};
  let loader = 'vanilla';
  let loaderVersion = '';
  if (d['fabric-loader']) { loader = 'fabric'; loaderVersion = d['fabric-loader']; }
  else if (d['quilt-loader']) { loader = 'quilt'; loaderVersion = d['quilt-loader']; }
  else if (d.neoForge) { loader = 'neoforge'; loaderVersion = d.neoForge; }
  else if (d.forge) { loader = 'forge'; loaderVersion = d.forge; }
  return { loader, loaderVersion, gameVersion: d.minecraft || '' };
}

/**
 * 并发下载整合包里的文件：单个文件失败只记下来，不炸掉整个导入。
 * FCL 也是这样——一个模组下架了，游戏还是应该能装好、能启动。
 */
async function downloadPackFiles(files, targetRoot, onOne, onLog, signal) {
  const failed = [];
  let done = 0;
  await net.pool(files, 6, async (f) => {
    try {
      const dest = safeJoin(targetRoot, f.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (fs.existsSync(dest) && !(f.hashes && f.hashes.sha1)) { done++; return; }
      await net.download(f.downloads || [], dest, { sha1: f.hashes && f.hashes.sha1, timeout: 300000, signal });
    } catch (err) {
      // 取消不算"文件坏了"，要原样抛出去
      if (signal && signal.aborted) throw new Error('已取消');
      failed.push({ path: f.path, message: err.message });
      onLog(`跳过 ${f.path}：${err.message}`);
    }
    done++;
    if (onOne) onOne(done, files.length, f.path);
  }, signal);
  if (failed.length) {
    onLog(`${failed.length}/${files.length} 个文件没下下来，已跳过（游戏能启动，这些模组/资源会缺）`);
  }
  return failed;
}


/** 把暂存目录里的东西整体挪进实例目录（同一磁盘上 rename 是瞬时的） */
function moveInto(from, to) {
  const walk = (rel) => {
    const src = path.join(from, rel);
    for (const name of fs.readdirSync(src)) {
      const r = rel ? path.join(rel, name) : name;
      const a = path.join(from, r);
      const b = path.join(to, r);
      const st = fs.statSync(a);
      if (st.isDirectory()) {
        fs.mkdirSync(b, { recursive: true });
        walk(r);
      } else {
        fs.mkdirSync(path.dirname(b), { recursive: true });
        try { fs.renameSync(a, b); } catch { fs.copyFileSync(a, b); try { fs.unlinkSync(a); } catch {} }
      }
    }
  };
  walk('');
}

/**
 * CurseForge 的文件按并发下。
 * 以前是 for 循环一个一个串行，400 个模组的包就是 400 次"查 API + 下载"，
 * 一次 1.5 秒起，二十分钟也就跑了个开头。
 */
async function downloadCfFiles(files, root, key, onOne, onLog, signal) {
  const failed = [];
  let done = 0;
  await net.pool(files, 6, async (f) => {
    try {
      if (signal && signal.aborted) throw new Error('已取消');
      await curseforgeRawDownload(key, f, root, signal);
    } catch (err) {
      if (signal && signal.aborted) throw new Error('已取消');
      failed.push({ path: `mods/${f.projectID}-${f.fileID}`, message: err.message });
      onLog(`模组 ${f.projectID}/${f.fileID} 下载失败：${err.message}`);
    }
    done += 1;
    if (onOne) onOne(done, files.length);
  }, signal);
  return failed;
}

async function extractOverrides(zip, dir, prefix, onLog) {
  let count = 0;
  for (const entry of zip.getEntries()) {
    if (!entry.entryName.startsWith(prefix + '/') || entry.isDirectory) continue;
    const rel = entry.entryName.slice(prefix.length + 1);
    if (!rel) continue;
    const dest = safeJoin(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, entry.getData());
    count++;
  }
  if (count) onLog(`已写入 ${count} 个 override 文件`);
}

/**
 * 安装整合包。
 * @param {object} o {file, dir, name, javaPath, onProgress, onLog}
 */
async function installMrpack(o) {
  const { file, dir, name, javaPath, onProgress = () => {}, onLog = () => {}, dlProgress = () => {}, signal = null } = o;
  const zip = new AdmZip(file);
  const index = readIndex(zip);
  if (!index) throw new Error('这个压缩包不是 Modrinth 整合包（缺少 modrinth.index.json）');

  const deps = depsOf(index);
  if (!deps.gameVersion) throw new Error('整合包没有写游戏版本，不装');
  onLog(`识别到整合包「${index.name || name}」，游戏版本 ${deps.gameVersion}，加载器 ${deps.loader}`);

  // 1. 原版底座
  onProgress(0.02, '安装原版游戏');
  await installer.install({
    id: deps.gameVersion,
    dir,
    onProgress: (p, t) => onProgress(0.02 + p * 0.25, t),
    onLog,
    signal,
  });

  // 2. 加载器
  let instanceId = deps.gameVersion;
  if (deps.loader !== 'vanilla') {
    onProgress(0.3, `安装 ${deps.loader}`);
    const res = await loaders.install({
      kind: deps.loader,
      gameVersion: deps.gameVersion,
      loaderVersion: deps.loaderVersion,
      dir,
      javaPath,
      onProgress: (p, t) => onProgress(0.3 + p * 0.35, t),
      onLog,
      signal,
    });
    instanceId = res.id;
  }

  // 整合包的文件按「实例目录」存放，和游戏共用 libraries/assets
  const targetRoot = path.join(dir, 'versions', instanceId);
  // 同版本同加载器已经注册过实例：文件会合并进去，说清楚，别让用户以为新建了一个
  if (fs.existsSync(path.join(targetRoot, 'ael.json'))) {
    onLog(`已经有 ${instanceId} 这个实例了，整合包文件会合并进它（原版和加载器不会重复下载）`);
  }
  fs.mkdirSync(targetRoot, { recursive: true });

  // 3. 整合包文件
  const files = index.files || [];
  onLog(`需要下载 ${files.length} 个整合包文件`);
  const failed = await downloadPackFiles(files, targetRoot, (done, total, path) => {
    dlProgress(done / (total || 1), path);
    onProgress(0.65 + (done / (total || 1)) * 0.3, `下载 ${path}`);
  }, onLog, signal);

  // 4. overrides（客户端部分）
  await extractOverrides(zip, targetRoot, 'overrides', onLog);
  await extractOverrides(zip, targetRoot, 'client-overrides', onLog);

  onProgress(1, '整合包安装完成');
  return { instanceId, ...deps, name: index.name || name, failed };
}

/** 普通 zip：直接解压到游戏目录（CurseForge 以外的简易整合包） */
async function installPlainZip(o) {
  const { file, onLog = () => {}, onProgress = () => {} } = o;
  const dir = o.instanceDir || o.dir;
  const zip = new AdmZip(file);
  const entries = zip.getEntries();
  const names = entries.map((e) => e.entryName);
  // 常见的"套一层目录"结构，自动剥掉共同前缀
  const firstSegs = [...new Set(names.map((n) => n.split('/')[0]))];
  const strip = firstSegs.length === 1 && names.every((n) => n.includes('/')) ? firstSegs[0] + '/' : '';

  let count = 0;
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const rel = entry.entryName.slice(strip.length);
    if (!rel) continue;
    const dest = safeJoin(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, entry.getData());
    count++;
  }
  onLog(`已解压 ${count} 个文件`);
  onProgress(1, '解压完成');
  return { instanceId: null, plain: true, count };
}

async function install(o) {
  const zip = new AdmZip(o.file);
  const isMrpack = !!zip.getEntry('modrinth.index.json');
  return isMrpack ? installMrpack(o) : installPlainZip(o);
}

module.exports = { install, installMrpack, installPlainZip, depsOf, KIND_DIR };

/* ------------------------------------------------------------------
 * 导入识别
 *
 * 整合包的目录结构五花八门，所以这里不"按格式分支"，而是按证据收：
 *   1. 先找"壳"：整包只有一个顶层文件夹且它不是 .minecraft 时，把它当壳剥掉
 *   2. 再找游戏根：有 .minecraft/ 就用它，否则整个包就是游戏根
 *   3. 版本信息按可信度取第一个非空的：
 *        modrinth.index.json → CurseForge manifest.json → mmc-pack.json
 *        → patches 下的组件 json → 游戏根 versions 下的版本 json → logs/latest.log
 *   4. 铺文件时保留游戏根下的结构，跳过 versions/logs/crash-reports
 * ------------------------------------------------------------------ */

/** 压缩包里的文件路径（已去掉 __MACOSX 垃圾） */
function fileNames(zip) {
  return zip.getEntries().filter((e) => !e.isDirectory).map((e) => e.entryName).filter((n) => !n.startsWith('__MACOSX/'));
}

const MINECRAFT_DIRS = /^(\.minecraft|minecraft)$/i;
const META_NAMES = /^(mmc-pack\.json|instance\.cfg|instance\.png|icon\.png|manifest\.json|modrinth\.index\.json)$/;

/** 找壳：唯一顶层目录、且它不是 .minecraft（那是游戏根，不是壳） */
function findShell(names) {
  const segs = [...new Set(names.map((n) => n.split('/')[0]))];
  if (segs.length !== 1 || !names.every((n) => n.includes('/'))) return '';
  if (MINECRAFT_DIRS.test(segs[0])) return '';
  return segs[0] + '/';
}

const LOADER_UIDS = {
  'net.fabricmc.fabric-loader': 'fabric',
  'org.quiltmc.quilt-loader': 'quilt',
  'net.minecraftforge': 'forge',
  'net.neoforged': 'neoforge',
  'net.minecraftforge.optifine': 'optifine',
};

function emptyInfo() {
  return { gameVersion: '', loader: 'vanilla', loaderVersion: '', source: '' };
}

/** MultiMC / Prism 的 components 数组 → 版本信息 */
function fromComponents(comps) {
  const out = emptyInfo();
  if (!Array.isArray(comps)) return out;
  const low = (u) => String(u || '').toLowerCase();
  const ver = (uid) => (comps.find((c) => low(c.uid) === uid) || {}).version || '';
  out.gameVersion = ver('net.minecraft');
  for (const [uid, loader] of Object.entries(LOADER_UIDS)) {
    const v = ver(uid);
    if (v) { out.loader = loader; out.loaderVersion = v; out.source = 'mmc-pack.json'; break; }
  }
  return out;
}

/** 从版本 id 猜：fabric-loader-0.15.11-1.20.1 / 1.20.1-forge-47.2.0 / neoforge-21.1.80 */
function fromVersionId(id, inheritsFrom) {
  const out = emptyInfo();
  const s = String(id || '');
  let m;
  if ((m = s.match(/^fabric-loader-([\w.]+)-(.+)$/))) { out.loader = 'fabric'; out.loaderVersion = m[1]; out.gameVersion = m[2]; }
  else if ((m = s.match(/^quilt-loader-([\w.]+)-(.+)$/))) { out.loader = 'quilt'; out.loaderVersion = m[1]; out.gameVersion = m[2]; }
  else if ((m = s.match(/^(.+?)-forge-([\w.]+)$/))) { out.loader = 'forge'; out.loaderVersion = m[2]; out.gameVersion = m[1]; }
  else if ((m = s.match(/^neoforge-([\w.]+)$/))) { out.loader = 'neoforge'; out.loaderVersion = m[1]; out.gameVersion = inheritsFrom || ''; }
  else if (/^\d+\.\d+(\.\d+)?$/.test(s)) { out.gameVersion = s; }
  if (!out.gameVersion && inheritsFrom) out.gameVersion = inheritsFrom;
  if (out.loader) out.source = out.source || 'versions 里的版本 json';
  return out;
}

/** 从启动日志里捞（整合包自己跑过一次的话这里最准） */
function fromLog(text) {
  const out = emptyInfo();
  if (!text) return out;
  let m = text.match(/Loading Minecraft (\S+) with (Fabric|Forge|NeoForge|Quilt) Loader (\S+)/i);
  if (m) {
    const k = m[2].toLowerCase();
    out.gameVersion = m[1];
    out.loader = k;
    out.loaderVersion = m[3];
    out.source = 'logs/latest.log';
    return out;
  }
  m = text.match(/Minecraft Version: (\S+)/);
  if (m) { out.gameVersion = m[1]; out.source = 'logs/latest.log'; }
  return out;
}

/**
 * 从游戏根里的证据找版本信息：versions 下的版本 json 优先，其次 logs/latest.log。
 * Prism 有时只给 instance.cfg 不给 mmc-pack.json，这时也靠它兜底。
 */
function scanEvidence(zip, raw, shell, gameRoot) {
  const names = raw.map((n) => (shell && n.startsWith(shell) ? n.slice(shell.length) : n));
  const pre = shell + (gameRoot || '');
  let best = emptyInfo();
  const verJsonNames = names.filter((n) => /^(\.minecraft\/)?versions\/[^/]+\/[^/]+\.json$/.test(n));
  for (const vn of verJsonNames) {
    let vj = null;
    try { vj = JSON.parse(zip.getEntry(shell + vn).getData().toString('utf8')); } catch {}
    if (!vj) continue;
    const cand = fromVersionId(vj.id || path.basename(vn, '.json'), vj.inheritsFrom);
    if (cand.loader && cand.gameVersion) return cand;
    if (!best.gameVersion && cand.gameVersion) best = cand;
  }
  if (best.gameVersion) return best;
  try {
    const ent = zip.getEntry(pre + 'logs/latest.log');
    if (ent) {
      const l = fromLog(ent.getData().toString('utf8').slice(-20000));
      if (l.gameVersion) return l;
    }
  } catch {}
  return best;
}

/**
 * 只读识别，不落盘。
 * 返回 { kind, name, gameVersion, loader, loaderVersion, source, files, shell, gameRoot, notes }
 *   kind: mrpack | curseforge | mmc | plain | unknown
 */
function analyze(file) {
  const zip = new AdmZip(file);
  const base = path.basename(file).replace(/\.(zip|mrpack|jar|7z)$/i, '');
  const raw = fileNames(zip);
  const shell = findShell(raw);
  const names = raw.map((n) => (shell && n.startsWith(shell) ? n.slice(shell.length) : n));

  // 游戏根：.minecraft/ 优先；没有就整个包当游戏根
  const gameRoot = names.some((n) => n.startsWith('.minecraft/')) ? '.minecraft/' : '';

  const info = {
    kind: 'plain',
    name: base,
    gameVersion: '',
    loader: 'vanilla',
    loaderVersion: '',
    source: '',
    files: names.length,
    shell,
    gameRoot,
    notes: [],
  };

  // 元数据文件可能落在包根，也可能落在 .minecraft/ 里（两种都见过）
  const metaCandidates = (name) => [name, '.minecraft/' + name, 'minecraft/' + name];
  const findMeta = (name) => {
    for (const c of metaCandidates(name)) {
      const p = shell + c;
      if (raw.includes(p)) return { rel: c, full: p };
    }
    return null;
  };
  const readMeta = (name) => {
    const hit = findMeta(name);
    if (!hit) return null;
    try { return JSON.parse(zip.getEntry(hit.full).getData().toString('utf8')); } catch { return null; }
  };
  const gameRel = (rel) => (gameRoot ? gameRoot + rel : rel);
  const readGame = (rel) => {
    const p = shell + gameRel(rel);
    if (!raw.includes(p)) return null;
    try { return JSON.parse(zip.getEntry(p).getData().toString('utf8')); } catch { return null; }
  };
  const textGame = (rel) => {
    const p = shell + gameRel(rel);
    if (!raw.includes(p)) return null;
    try { return zip.getEntry(p).getData().toString('utf8'); } catch { return null; }
  };

  /* 1. Modrinth */
  const idx = readMeta('modrinth.index.json');
  if (idx && idx.dependencies) {
    const d = depsOf(idx);
    return {
      ...info,
      kind: 'mrpack',
      name: idx.name || base,
      gameVersion: d.gameVersion,
      loader: d.loader,
      loaderVersion: d.loaderVersion,
      source: 'modrinth.index.json',
      files: (idx.files || []).length,
      notes: ['Modrinth 整合包：自动装原版 + 加载器，再下包内文件'],
    };
  }

  /* 2. CurseForge */
  const man = readMeta('manifest.json');
  if (man && man.minecraft) {
    const mc = man.minecraft.version || '';
    const lid = ((man.minecraft.modLoaders || [])[0] || {}).id || '';
    const sep = lid.indexOf('-');
    let loader = 'vanilla';
    let loaderVersion = '';
    if (sep > 0) {
      const k = lid.slice(0, sep).toLowerCase();
      loader = ['forge', 'neoforge', 'fabric', 'quilt'].includes(k) ? k : 'vanilla';
      loaderVersion = lid.slice(sep + 1);
    }
    return {
      ...info,
      kind: 'curseforge',
      name: man.name || base,
      gameVersion: mc,
      loader,
      loaderVersion,
      source: 'manifest.json',
      files: (man.files || []).length,
      notes: [
        'CurseForge 整合包：自动装原版 + 加载器',
        (man.files || []).length
          ? `包内 ${(man.files || []).length} 个模组要从 CurseForge 下，没填 API Key 会跳过（游戏能启动）`
          : '包内没有清单化模组，直接解压 overrides',
      ],
    };
  }

  /* 3. MultiMC / Prism：mmc-pack.json + instance.cfg + patches 下的组件 json */
  const mmcPack = readMeta('mmc-pack.json');
  const hasInstanceCfg = !!findMeta('instance.cfg');
  const patchNames = names.filter((n) => /^patches\/[^/]+\.json$/.test(n) || /^patches\/[^/]+\/[^/]+\.json$/.test(n));
  if (mmcPack || hasInstanceCfg || patchNames.length) {
    let comps = (mmcPack && mmcPack.components) || [];
    // Prism 常把加载器拆到 patches/xxx.json，只读 mmc-pack.json 会漏掉加载器版本
    for (const pn of patchNames) {
      const full = shell + pn;
      let pj = null;
      try { pj = JSON.parse(zip.getEntry(full).getData().toString('utf8')); } catch {}
      if (!pj) continue;
      if (Array.isArray(pj.components)) comps = comps.concat(pj.components);
      else if (pj.uid) comps.push({ uid: pj.uid, version: pj.version });
    }
    let v = fromComponents(comps);
    if (!v.gameVersion) v = scanEvidence(zip, raw, shell, gameRoot);
    return {
      ...info,
      kind: 'mmc',
      name: (mmcPack && mmcPack.name) || base,
      gameVersion: v.gameVersion,
      loader: v.loader,
      loaderVersion: v.loaderVersion,
      source: v.source || (mmcPack ? 'mmc-pack.json' : 'patches 组件'),
      notes: [
        'MultiMC / Prism 实例：自动装原版 + 加载器，再把 .minecraft 铺进实例目录',
        patchNames.length ? `读到 ${patchNames.length} 个 patches 组件文件` : '',
      ].filter(Boolean),
    };
  }

  /* 4. 普通包：从游戏根 versions 下的版本 json、启动日志里找证据 */
  const best = scanEvidence(zip, raw, shell, gameRoot);

  const rels = names.map((n) => (gameRoot && n.startsWith(gameRoot) ? n.slice(gameRoot.length) : n));
  const hasGameDirs = rels.some((n) => /^(mods|config|saves|resourcepacks|shaderpacks|datapacks|options\.txt)\b/.test(n));
  const isJarOnly = rels.some((n) => /\.jar$/i.test(n));
  if (hasGameDirs || isJarOnly || best.gameVersion) {
    const notes = [];
    if (best.source) notes.push(`版本信息来自 ${best.source}`);
    notes.push(best.gameVersion ? '自动装这个版本和加载器，再把包里的文件铺进去' : '包里没写游戏版本：导入时会让你选一个版本和加载器');
    return {
      ...info,
      kind: 'plain',
      name: base,
      gameVersion: best.gameVersion,
      loader: best.loader,
      loaderVersion: best.loaderVersion,
      source: best.source,
      notes,
    };
  }

  return { ...info, kind: 'unknown', notes: ['里面没有任何像 Minecraft 的东西（没有 mods / config / .minecraft / 版本信息）'] };
}

/**
 * 从一个文件直接装出一个能启动的实例（导入即装好）。
 * @param {object} o {file, dir, name, javaPath, curseforgeKey, override, onProgress, onLog}
 */
async function installFromFile(o) {
  const { file, dir, javaPath, curseforgeKey } = o;
  const onProgress = o.onProgress || (() => {});
  const onLog = o.onLog || (() => {});
  const signal = o.signal || null;
  const info = analyze(file);
  if (info.kind === 'unknown') throw new Error(info.notes[0] || '这个包认不出来');

  // 包里没写版本：用导入面板里选的条件补上，保证"导入=装好"
  const ov = o.override || {};
  if (ov.gameVersion) info.gameVersion = ov.gameVersion;
  if (ov.loader != null) info.loader = ov.loader;
  if (ov.loaderVersion != null && ov.loaderVersion !== '') info.loaderVersion = ov.loaderVersion;
  if (!info.gameVersion) throw new Error(`${info.name} 里没有写 Minecraft 版本，需要先选一个再导入`);
  if (ov.gameVersion) {
    onLog(`按你选的条件安装：Minecraft ${info.gameVersion} / ${info.loader === 'vanilla' ? '原版' : info.loader + (info.loaderVersion ? ' ' + info.loaderVersion : ' 最新')}`);
  } else if (info.source) {
    onLog(`从${info.source}读到版本：Minecraft ${info.gameVersion} / ${info.loader === 'vanilla' ? '原版' : info.loader + ' ' + (info.loaderVersion || '最新')}`);
  }

  const zip = new AdmZip(file);

  // 原版底座（1.21.11 这种版本光资源文件就 4593 个 / 435 MB，占了绝大部分时间）
  // 模组文件跟它是两条互不相干的下载链路，所以**同时下**，不要一个等一个。
  let vP = 0, lP = 0, fP = 0;
  const emit = (text) => onProgress(0.02 + vP * 0.46 + lP * 0.14 + fP * 0.36, text);
  const staging = path.join(dir, 'versions', `.importing-${Date.now().toString(36)}`);
  let packTask = null;
  let failedFiles = [];

  if (info.kind === 'mrpack') {
    const index = readIndex(zip);
    const files = index.files || [];
    if (files.length) {
      onLog(`包里 ${files.length} 个文件要下载，和原版同时进行`);
      packTask = downloadPackFiles(files, staging, (done, total, p) => {
        fP = done / (total || 1);
        emit(`下载整合包文件 ${done}/${total} · ${String(p).split('/').pop()}`);
      }, onLog, signal);
    }
  } else if (info.kind === 'curseforge') {
    const man0 = readMeta(zip, info);
    const files0 = (man0 && man0.files) || [];
    if (files0.length && curseforgeKey) {
      onLog(`包里 ${files0.length} 个文件要下载，和原版同时进行`);
      packTask = downloadCfFiles(files0, staging, curseforgeKey, (done, total) => {
        fP = done / (total || 1);
        emit(`下载模组 ${done}/${total}`);
      }, onLog, signal);
    }
  }

  // 1. 原版底座
  emit(`安装原版 ${info.gameVersion}`);
  await installer.install({
    id: info.gameVersion,
    dir,
    onProgress: (p, t) => { vP = p; emit(t); },
    onLog,
    signal,
  });

  // 2. 加载器（版本留空就装最新）
  let instanceId = info.gameVersion;
  if (info.loader !== 'vanilla') {
    emit(`安装 ${info.loader} ${info.loaderVersion || '（最新）'}`);
    const res = await loaders.install({
      kind: info.loader,
      gameVersion: info.gameVersion,
      loaderVersion: info.loaderVersion,
      dir,
      javaPath,
      onProgress: (p, t) => { lP = p; emit(t); },
      onLog,
      signal,
    });
    instanceId = res.id;
  }

  const targetRoot = path.join(dir, 'versions', instanceId);
  if (fs.existsSync(path.join(targetRoot, 'ael.json'))) {
    onLog(`已经有 ${instanceId} 这个实例了，整合包文件会合并进它（原版和加载器不会重复下载）`);
  }
  fs.mkdirSync(targetRoot, { recursive: true });

  // 3. 把同时下载好的文件挪进实例目录，再铺 overrides
  if (packTask) {
    emit('等待整合包文件下载完');
    failedFiles = (await packTask) || [];
    if (fs.existsSync(staging)) {
      moveInto(staging, targetRoot);
      try { fs.rmSync(staging, { recursive: true, force: true }); } catch {}
    }
  }
  if (info.kind === 'mrpack') {
    await extractOverrides(zip, targetRoot, 'overrides', onLog);
    await extractOverrides(zip, targetRoot, 'client-overrides', onLog);
  } else if (info.kind === 'curseforge') {
    await extractOverrides(zip, targetRoot, 'overrides', onLog);
    if (!curseforgeKey && !packTask) {
      const man = readMeta(zip, info);
      const files = (man && man.files) || [];
      if (files.length) onLog(`包里有 ${files.length} 个模组要 CurseForge 下载，没填 API Key，已跳过（游戏能启动，但没模组）`);
    }
  } else {
    // MultiMC / Prism / 普通整合包：把游戏根下的文件原样铺过去
    const count = copyGameRoot(zip, targetRoot, info.shell, info.gameRoot, onLog);
    if (!count) onLog('包里没有可铺的游戏文件（可能只有元数据）');
  }

  onProgress(1, '导入完成');
  return {
    instanceId,
    kind: info.kind,
    name: info.name,
    gameVersion: info.gameVersion,
    loader: info.loader,
    loaderVersion: info.loaderVersion,
    source: info.source,
    failed: failedFiles,
  };
}

/** CurseForge 的 manifest 在装完之后再读一次（位置可能是根，也可能是 .minecraft） */
function readMeta(zip, info) {
  const cands = ['manifest.json', '.minecraft/manifest.json', 'minecraft/manifest.json'].map((c) => info.shell + c);
  for (const c of cands) {
    if (!zip.getEntry(c)) continue;
    try { return JSON.parse(zip.getEntry(c).getData().toString('utf8')); } catch {}
  }
  return null;
}

// 不搬的东西：版本我们自己在装、日志和截图对新实例没用
const SKIP_COPY = /^(versions|logs|crash-reports|screenshots)\//;
const META_AT_ROOT = /^(mmc-pack\.json|instance\.cfg|instance\.png|icon\.png|manifest\.json|patches\/.*)$/;

/** 把包内游戏根（'' 或 '.minecraft/'）的文件铺到实例目录 */
function copyGameRoot(zip, targetRoot, shell, gameRoot, onLog = () => {}) {
  const pre = shell + (gameRoot || '');
  let count = 0;
  let skipped = 0;
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    let name = entry.entryName;
    if (name.startsWith('__MACOSX/')) continue;
    if (pre) {
      if (!name.startsWith(pre)) continue;
      name = name.slice(pre.length);
    } else {
      // 没有 .minecraft/ 时，包根就是游戏根：元数据文件留着没用，跳过
      if (META_AT_ROOT.test(name)) { skipped++; continue; }
    }
    if (!name) continue;
    if (SKIP_COPY.test(name)) { skipped++; continue; }
    const dest = safeJoin(targetRoot, name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, entry.getData());
    count++;
  }
  if (count) onLog(`已写入 ${count} 个文件${skipped ? `（跳过 ${skipped} 个版本/日志/元数据）` : ''}`);
  return count;
}

/** CurseForge 单个文件下载（manifest 里的 projectID/fileID） */
async function curseforgeRawDownload(key, f, root, signal) {
  const url = `https://api.curseforge.com/v1/mods/${f.projectID}/files/${f.fileID}`;
  const timeout = AbortSignal.timeout(20000);
  const sig = signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : (signal || timeout);
  const res = await fetch(url, { headers: { 'x-api-key': key, Accept: 'application/json' }, signal: sig });
  if (!res.ok) throw new Error(`CurseForge ${res.status}`);
  const j = await res.json();
  const fileInfo = j && j.data;
  const link = fileInfo && (fileInfo.downloadUrl || `https://edge.forgecdn.net/files/${String(fileInfo.id).slice(0, 4)}/${String(fileInfo.id).slice(4)}/${encodeURIComponent(fileInfo.fileName)}`);
  if (!link) throw new Error('没拿到下载地址');
  const name = (fileInfo && fileInfo.fileName) || decodeURIComponent(String(link).split('/').pop() || `${f.projectID}-${f.fileID}.jar`);
  const dest = safeJoin(root, path.join('mods', name));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await net.download([link], dest, { timeout: 300000, signal });
  return dest;
}

module.exports = { install, installMrpack, installPlainZip, depsOf, KIND_DIR, analyze, installFromFile, copyGameRoot };
