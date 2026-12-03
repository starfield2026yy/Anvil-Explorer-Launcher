// 模组加载器安装：Fabric / Quilt 走 meta 接口，Forge / NeoForge 跑官方 installer
const fs = require('fs');
const path = require('path');
const net = require('./net');
const installer = require('./install');
const javaUtil = require('./java');
const javaauto = require('./javaauto');

const FABRIC = 'https://meta.fabricmc.net/v2';
const QUILT = 'https://meta.quiltmc.org/v3';
const FORGE_MAVEN = 'https://maven.minecraftforge.net';
const NEOFORGE_MAVEN = 'https://maven.neoforged.net/releases';
const BMCL_MAVEN = 'https://bmclapi2.bangbang93.com/maven';

const LOADER_LABEL = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', optifine: 'OptiFine' };

function loaderDir(dir, id) {
  return path.join(dir, 'versions', id);
}

/** 把 profile 里的 inheritsFrom 合成一份完整 JSON，并保证 {id}.json 落盘 */
async function writeMerged(dir, id) {
  const { json } = await installer.collect(id, null, 0, dir);
  await installer.ensureLibraries(json, dir);
  const vdir = loaderDir(dir, id);
  fs.mkdirSync(vdir, { recursive: true });
  fs.writeFileSync(path.join(vdir, `${id}.json`), JSON.stringify(json, null, 2), 'utf8');
  return json;
}

/** Fabric / Quilt：拉官方 profile，补一份父版本的 jar */
async function installMetaLoader(o) {
  const { kind, gameVersion, loaderVersion, dir, onProgress = () => {}, onLog = () => {} } = o;
  const base = kind === 'quilt' ? QUILT : FABRIC;
  onLog(`正在查询 ${LOADER_LABEL[kind]} ${loaderVersion || '最新版'} / ${gameVersion}`);

  let loader = loaderVersion;
  if (!loader) {
    const list = await net.fetchJson([`${base}/versions/loader/${gameVersion}`]);
    if (!Array.isArray(list) || !list.length) throw new Error(`${gameVersion} 没有可用的 ${LOADER_LABEL[kind]} 版本`);
    loader = list[0].loader.version;
  }

  const profileUrl = `${base}/versions/loader/${gameVersion}/${loader}/profile/json`;
  const profile = await net.fetchJson([profileUrl]);
  const id = profile.id;

  const vdir = loaderDir(dir, id);
  fs.mkdirSync(vdir, { recursive: true });
  fs.writeFileSync(path.join(vdir, `${id}.json`), JSON.stringify(profile, null, 2), 'utf8');

  onLog(`正在准备 ${gameVersion} 的依赖库`);
  // 父版本必须已安装（原版），否则加载器启动时没有 Minecraft 本体
  await installer.install({ id: gameVersion, dir, onProgress: (p, t) => onProgress(p * 0.9, t), onLog });

  // 沿用父版本 jar，作为这个加载器实例自己的 jar
  const parentJar = path.join(dir, 'versions', gameVersion, `${gameVersion}.jar`);
  const selfJar = path.join(vdir, `${id}.jar`);
  if (fs.existsSync(parentJar) && !fs.existsSync(selfJar)) fs.copyFileSync(parentJar, selfJar);

  // natives 也要跟着搬过来，否则 LWJGL 找不到本地库
  const parentNatives = path.join(dir, 'versions', gameVersion, 'natives');
  const selfNatives = path.join(vdir, 'natives');
  if (fs.existsSync(parentNatives)) {
    fs.mkdirSync(selfNatives, { recursive: true });
    for (const f of fs.readdirSync(parentNatives)) {
      const to = path.join(selfNatives, f);
      if (!fs.existsSync(to)) fs.copyFileSync(path.join(parentNatives, f), to);
    }
  }

  await writeMerged(dir, id);
  onProgress(1, `${LOADER_LABEL[kind]} 安装完成`);
  return { id, loader: kind, loaderVersion: loader, gameVersion };
}

/** 从 maven-metadata.xml 里挑出与游戏版本匹配的加载器版本 */
function pickVersion(xml, gameVersion, kind) {
  const versions = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
  if (kind === 'forge') {
    // 1.21.1 -> 1.21.1-52.x.x
    const fit = versions.filter((v) => v.startsWith(`${gameVersion}-`));
    if (!fit.length) return null;
    return fit[fit.length - 1].slice(gameVersion.length + 1);
  }
  // neoforge：1.21.1 -> 21.1.x
  const minor = gameVersion.split('.').slice(1).join('.');
  const fit = versions.filter((v) => v.startsWith(`${minor}.`));
  if (!fit.length) return null;
  return fit[fit.length - 1];
}

function javaExe(configured) {
  if (configured && fs.existsSync(configured)) return configured;
  return null;
}

async function resolveJava(configured, major = 17, o = {}) {
  const picked = javaExe(configured);
  if (picked) return picked;
  const list = await javaUtil.detect();
  const fit = list.find((j) => j.major === major) || list.find((j) => j.major >= major) || list[0];
  if (fit) return fit.path;
  // 和 FCL 一样：装加载器要 Java 时自己装一份，不逼用户先配环境
  if (!o.userRoot) throw new Error(`安装 Forge 需要 Java ${major}，请在设置里指定 Java 路径`);
  o.onLog && o.onLog(`没有 Java ${major}，先自动安装 Temurin JRE ${major}`);
  const bin = await javaauto.ensure({
    userRoot: o.userRoot, major, detected: list,
    onProgress: o.onProgress || (() => {}), onLog: o.onLog || (() => {}),
  });
  if (!bin) throw new Error(`自动安装 Java ${major} 失败`);
  return bin;
}

function runInstaller(javaPath, installerJar, gameDir, onLog) {
  return new Promise((resolve, reject) => {
    const { spawn } = require('child_process');
    onLog('正在运行 Forge installer（第一次安装会比较久）');
    const child = spawn(javaPath, ['-jar', installerJar, '--installClient', gameDir], {
      cwd: path.dirname(installerJar),
      windowsHide: true,
    });
    let out = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      reject(new Error('安装器运行超时（10 分钟），可以检查网络后重试'));
    }, 10 * 60 * 1000);
    child.stdout.on('data', (d) => { const t = d.toString(); out += t; onLog(t.trim()); });
    child.stderr.on('data', (d) => { const t = d.toString(); out += t; onLog(t.trim()); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`安装器退出码 ${code}，日志：${out.slice(-400)}`));
    });
  });
}

/** Forge / NeoForge：下 installer jar，交给官方安装器 */
async function installForge(o) {
  const { kind, gameVersion, loaderVersion, dir, javaPath, onProgress = () => {}, onLog = () => {} } = o;
  const maven = kind === 'neoforge' ? NEOFORGE_MAVEN : FORGE_MAVEN;
  const mavenPath = kind === 'neoforge' ? 'net/neoforged/neoforge' : 'net/minecraftforge/forge';
  onLog(`正在查询 ${LOADER_LABEL[kind]} / ${gameVersion} 的版本列表`);

  const metaXml = await net.fetchText([
    `${BMCL_MAVEN}/${mavenPath}/maven-metadata.xml`,
    `${maven}/${mavenPath}/maven-metadata.xml`,
  ]);
  let ver = loaderVersion;
  if (!ver) {
    ver = pickVersion(metaXml, gameVersion, kind);
    if (!ver) throw new Error(`没有找到适配 ${gameVersion} 的 ${LOADER_LABEL[kind]} 版本`);
  }

  const full = kind === 'neoforge' ? `neoforge-${ver}` : `${gameVersion}-${ver}`;
  const jarName = kind === 'neoforge' ? `neoforge-${ver}-installer.jar` : `forge-${full}-installer.jar`;
  const jarPath = `${maven}/${mavenPath}/${ver}/${jarName}`;
  const mirrorPath = `${BMCL_MAVEN}/${mavenPath}/${ver}/${jarName}`;
  // 部分镜像会 404，给几个备选：不同镜像前缀 + 官方 maven
  const altMirrors = [
    `https://bmclapi2.bangbang93.com/maven/${mavenPath}/${ver}/${jarName}`,
    `https://download.mcbbs.net/maven/${mavenPath}/${ver}/${jarName}`,
  ];
  const cacheDir = path.join(dir, '_installers');
  fs.mkdirSync(cacheDir, { recursive: true });
  const dest = path.join(cacheDir, jarName);

  onLog(`正在下载 ${jarName}`);
  try {
    await net.download([mirrorPath, ...altMirrors, jarPath], dest, { timeout: 300000 });
  } catch (err) {
    throw new Error(`下载 ${jarName} 失败（${err.message}）。这个版本可能在镜像上还没有，换一个版本或直接用官方安装包。`);
  }
  onProgress(0.25, '安装器已下载');

  // 原版底座先装好，installer 只需要补 forge 自己的库
  await installer.install({ id: gameVersion, dir, onProgress: (p, t) => onProgress(0.25 + p * 0.35, t), onLog });

  const java = await resolveJava(javaPath, kind === 'neoforge' ? 21 : 17, { userRoot: o.userRoot, onProgress, onLog });
  onLog(`使用 Java：${java}`);
  await runInstaller(java, dest, dir, onLog);
  onProgress(0.9, '安装器完成，正在整理版本信息');

  const id = kind === 'neoforge' ? `neoforge-${ver}` : `${gameVersion}-forge-${ver}`;
  if (!fs.existsSync(path.join(dir, 'versions', id, `${id}.json`))) {
    // installer 生成的目录名可能带额外前缀，兜底找一下
    const created = fs.readdirSync(path.join(dir, 'versions')).filter((n) => n.includes(ver) && n.includes(kind === 'forge' ? 'forge' : 'neoforge'));
    if (!created.length) throw new Error('安装器没有生成版本目录，可以查看日志定位问题');
    const real = created[0];
    await writeMerged(dir, real);
    onProgress(1, `${LOADER_LABEL[kind]} 安装完成`);
    return { id: real, loader: kind, loaderVersion: ver, gameVersion };
  }

  await writeMerged(dir, id);
  onProgress(1, `${LOADER_LABEL[kind]} 安装完成`);
  return { id, loader: kind, loaderVersion: ver, gameVersion };
}

/** OptiFine：官方只给网页下载，这里接受用户手动选择的 installer jar */
async function installOptifine(o) {
  const { gameVersion, dir, installerJar, javaPath, onProgress = () => {}, onLog = () => {} } = o;
  if (!installerJar || !fs.existsSync(installerJar)) throw new Error('请先选择 OptiFine 安装包（.jar）');
  await installer.install({ id: gameVersion, dir, onProgress: (p, t) => onProgress(p * 0.4, t), onLog });
  const java = await resolveJava(javaPath, 8);
  onLog('正在运行 OptiFine 安装器，出现图形界面时选择 Install 即可');
  await new Promise((resolve, reject) => {
    const { spawn } = require('child_process');
    const child = spawn(java, ['-jar', installerJar], { cwd: dir, windowsHide: false });
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('OptiFine 安装超时')); }, 10 * 60 * 1000);
    child.on('close', (c) => { clearTimeout(timer); c === 0 ? resolve() : reject(new Error(`OptiFine 安装器退出码 ${c}`)); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  onProgress(1, 'OptiFine 安装完成');
  return { id: gameVersion, loader: 'optifine', loaderVersion: '', gameVersion };
}

/** 查询某个游戏版本可用的加载器版本列表（给 UI 选版本用） */
async function listLoaderVersions(kind, gameVersion) {
  if (kind === 'fabric' || kind === 'quilt') {
    const base = kind === 'quilt' ? QUILT : FABRIC;
    const list = await net.fetchJson([`${base}/versions/loader/${gameVersion}`]);
    if (!Array.isArray(list)) return [];
    return list.slice(0, 40).map((x) => ({
      version: x.loader.version,
      stable: x.loader.stable !== false,
    }));
  }
  const maven = kind === 'neoforge' ? NEOFORGE_MAVEN : FORGE_MAVEN;
  const p = kind === 'neoforge' ? 'neoforged/neoforge' : 'minecraftforge/forge';
  const xml = await net.fetchText([`${BMCL_MAVEN}/net/${p}/maven-metadata.xml`, `${maven}/net/${p}/maven-metadata.xml`]);
  const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
  let out = [];
  if (kind === 'forge') {
    out = all.filter((v) => v.startsWith(`${gameVersion}-`)).map((v) => ({ version: v.slice(gameVersion.length + 1) }));
  } else {
    // NeoForge 版本号和 MC 版本不是一一对应：1.20.1 那一代是 47.x，其余从 1.20.2 起才跟着 minor 走
    const prefixes = [gameVersion === '1.20.1' ? '47.' : null, gameVersion.split('.').slice(1).join('.') + '.'].filter(Boolean);
    out = all
      .filter((v) => prefixes.some((p) => v.startsWith(p)))
      .map((v) => ({ version: v }));
  }
  return out.reverse().slice(0, 40);
}

async function install(o) {
  if (o.kind === 'fabric' || o.kind === 'quilt') return installMetaLoader(o);
  if (o.kind === 'forge' || o.kind === 'neoforge') return installForge(o);
  if (o.kind === 'optifine') return installOptifine(o);
  throw new Error(`未知的加载器：${o.kind}`);
}

module.exports = { install, listLoaderVersions, LOADER_LABEL };
