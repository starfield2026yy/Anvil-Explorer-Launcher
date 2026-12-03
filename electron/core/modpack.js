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
  const { file, dir, name, javaPath, onProgress = () => {}, onLog = () => {}, dlProgress = () => {} } = o;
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
    });
    instanceId = res.id;
  }

  // 整合包的文件按「实例目录」存放，和游戏共用 libraries/assets
  const targetRoot = path.join(dir, 'versions', instanceId);
  fs.mkdirSync(targetRoot, { recursive: true });

  // 3. 整合包文件
  const files = index.files || [];
  onLog(`需要下载 ${files.length} 个整合包文件`);
  let done = 0;
  await net.pool(files, 8, async (f) => {
    const dest = safeJoin(targetRoot, f.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const sha1 = f.hashes && f.hashes.sha1;
    await net.download(f.downloads || [], dest, { sha1, timeout: 300000 });
    done++;
    dlProgress(done / (files.length || 1), f.path);
    onProgress(0.65 + (done / (files.length || 1)) * 0.3, `下载 ${f.path}`);
  });

  // 4. overrides（客户端部分）
  await extractOverrides(zip, targetRoot, 'overrides', onLog);
  await extractOverrides(zip, targetRoot, 'client-overrides', onLog);

  onProgress(1, '整合包安装完成');
  return { instanceId, ...deps, name: index.name || name };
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
