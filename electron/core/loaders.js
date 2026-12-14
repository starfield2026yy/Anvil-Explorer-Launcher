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
  const { kind, gameVersion, loaderVersion, dir, onProgress = () => {}, onLog = () => {}, signal = null } = o;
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
  await installer.install({ id: gameVersion, dir, onProgress: (p, t) => onProgress(p * 0.9, t), onLog, signal });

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

/**
 * 装加载器要用的 Java。
 *
 * 这里**不再偷偷下载 JRE**：以前找不到 Java 就自己拉一份 Temurin，
 * 用户看到的现象是"装个整合包怎么还在下 Java"，而且这一步经常比安装本身还慢。
 * 现在只用已经装好的（设置里指定的、内置的、系统里的），一个都没有就直接报错，
 * 让用户去设置页选一个 —— 意图明确，也不会打乱他正在做的事。
 */
async function resolveJava(configured, major = 17) {
  const picked = javaExe(configured);
  if (picked) return picked;
  const list = await javaUtil.detect();
  const exact = list.find((j) => j.major === major);
  if (exact) return exact.path;
  // 同样只在 16 及以上才接受「更高的版本」；1.12.2 的 Forge 用 Java 17 是跑不起来的
  const newer = Number(major) >= 16
    ? [...list].filter((j) => Number(j.major) > Number(major)).sort((a, b) => Number(a.major) - Number(b.major))[0]
    : null;
  if (newer) return newer.path;
  const any = Number(major) >= 16 ? list.find((j) => j.major >= 8) : null;
  if (any) return any.path;
  throw new Error(`没有可用的 Java ${major}：装这个加载器要用 Java ${major}，请到「设置 → Java 运行时」里选一个（内置的 8/17/21/25 都能直接启用），装好后再点一次安装`);
}

/** 装 Forge / NeoForge 该用哪个 Java：统一走 javaauto 的规则，避免两套逻辑各算各的 */
function javaMajorFor(gameVersion) {
  return javaauto.majorFor(gameVersion);
}

/**
 * 老版 Forge installer（1.12.2 及更早）会检查目标目录里有没有 launcher_profiles.json，
 * 没有就直接退出（屏幕上一行 "There is no launcher_profiles.json"）。
 * HMCL / PCL 都是先塞一个空壳进去，这里照做：只在缺失时创建，绝不覆盖用户的。
 */
function ensureLauncherProfiles(gameDir, onLog = () => {}) {
  const f = path.join(gameDir, 'launcher_profiles.json');
  if (fs.existsSync(f)) return false;
  fs.mkdirSync(gameDir, { recursive: true });
  const shell = {
    profiles: {},
    settings: { enableSnapshots: false, enableAdvanced: false, keepLauncherOpen: false, showMenu: false, showGameLog: false, soundOn: false },
    version: 3,
    analyticsToken: '',
    analyticsFailCount: 0,
    selectedProfile: '',
    clientToken: '',
  };
  fs.writeFileSync(f, JSON.stringify(shell, null, 2), 'utf8');
  onLog('已放置 launcher_profiles.json（老版 Forge 安装器需要它才肯装）');
  return true;
}

function runInstaller(javaPath, installerJar, gameDir, onLog, signal) {
  return new Promise((resolve, reject) => {
    const { spawn } = require('child_process');
    try { ensureLauncherProfiles(gameDir, onLog); } catch {}
    onLog('正在运行 Forge installer（第一次安装会比较久）');
    const child = spawn(javaPath, ['-jar', installerJar, '--installClient', gameDir], {
      cwd: path.dirname(installerJar),
      windowsHide: true,
    });
    // 取消时把安装器进程一起收掉，否则它会在后台继续写文件
    if (signal) {
      if (signal.aborted) { try { child.kill(); } catch {} }
      else signal.addEventListener('abort', () => { try { child.kill(); } catch {} }, { once: true });
    }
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
      if (signal && signal.aborted) return reject(new Error('已取消'));
      if (code === 0) resolve(out);
      else reject(new Error(`安装器退出码 ${code}，日志：${out.slice(-400)}`));
    });
  });
}

/** Forge / NeoForge：下 installer jar，交给官方安装器 */
async function installForge(o) {
  const { kind, gameVersion, loaderVersion, dir, javaPath, onProgress = () => {}, onLog = () => {}, signal = null } = o;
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
  // Forge 的 maven 目录名是「游戏版本-加载器版本」（1.21.1-52.0.1），
  // 只用 52.0.1 拼会 404 —— 这是之前所有 Forge 安装都报 HTTP 404 的根因。
  const dirs = kind === 'forge' ? [`${gameVersion}-${ver}`, ver] : [ver];
  const urls = [];
  for (const d of dirs) {
    const rel = `${mavenPath}/${d}/${jarName}`;
    urls.push(
      `${BMCL_MAVEN}/${rel}`,
      `https://download.mcbbs.net/maven/${rel}`,
      `${maven}/${rel}`,
    );
  }
  const cacheDir = path.join(dir, '_installers');
  fs.mkdirSync(cacheDir, { recursive: true });
  const dest = path.join(cacheDir, jarName);

  onLog(`正在下载 ${jarName}`);
  try {
    await net.download(urls, dest, { timeout: 300000, minSize: 50000, signal });
  } catch (err) {
    throw new Error(`下载 ${jarName} 失败：${err.message}\n先确认这个加载器版本在 maven 上确实存在，或者换个网络再试。`);
  }
  onProgress(0.25, '安装器已下载');

  // 原版底座先装好，installer 只需要补 forge 自己的库
  await installer.install({ id: gameVersion, dir, onProgress: (p, t) => onProgress(0.25 + p * 0.35, t), onLog, signal });

  const java = await resolveJava(javaPath, javaMajorFor(gameVersion));
  onLog(`使用 Java：${java}`);
  await runInstaller(java, dest, dir, onLog, signal);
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

module.exports = { ensureLauncherProfiles, install, listLoaderVersions, LOADER_LABEL };
