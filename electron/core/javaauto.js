// 自动装 Java 运行时（学 FCL 的思路：按需要的 Java 大版本去 Adoptium 拉 Temurin JRE，解到启动器自己的目录）
// 不依赖系统装没装 Java；只调用公开 API，代码自写
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const net = require('./net');

const API = 'https://api.adoptium.net/v3/assets/latest';
const CDN = 'https://api.adoptium.net/v3/binary/latest';

function platform() {
  if (process.platform === 'win32') return { os: 'windows', arch: process.arch === 'ia32' ? 'x86' : 'x64', kind: 'zip' };
  if (process.platform === 'darwin') return { os: 'mac', arch: process.arch === 'arm64' ? 'aarch64' : 'x64', kind: 'tar.gz' };
  return { os: 'linux', arch: process.arch === 'arm64' ? 'aarch64' : 'x64', kind: 'tar.gz' };
}

function jreRoot(userRoot) { return path.join(userRoot, 'java'); }

/** 内置运行时目录：开发时在项目 vendor/，打包后在 resources/vendor */
function vendorDirs() {
  const list = [];
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'vendor'));
  list.push(path.join(__dirname, '..', '..', 'vendor'));
  list.push(path.join(process.cwd(), 'vendor'));
  return list;
}

/** 内置的压缩包命名：jre-17-win-x64.zip（跟着 platform() 的 os/arch 走） */
function bundledArchive(major) {
  const p = platform();
  const os = process.platform === 'win32' ? 'win' : p.os;
  const name = `jre-${major}-${os}-${p.arch}.zip`;
  for (const dir of vendorDirs()) {
    const f = path.join(dir, 'java', name);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

function binOf(dir) {
  const win = process.platform === 'win32';
  const p = path.join(dir, 'bin', win ? 'java.exe' : 'java');
  return fs.existsSync(p) ? p : null;
}

/** 找已经装好的某个大版本（先在 java/ 下扫，再回落到系统里探测到的） */
function installed(userRoot, major, detected = []) {
  const root = jreRoot(userRoot);
  try {
    for (const name of fs.readdirSync(root)) {
      if (!name.startsWith(`jre-${major}`)) continue;
      const b = binOf(path.join(root, name));
      if (b) return b;
    }
  } catch {}
  const sys = detected.find((j) => Number(j.major) === Number(major));
  return sys ? sys.path : null;
}

/**
 * 比需要的大版本「够用」的已装 Java（只对 16 及以上放宽）。
 * 1.17 的版本 JSON 写的是 Java 16，但本机只有内置的 17 时，
 * 不应该再去下一个 16 —— 直接拿 17 用。
 */
function installedNewer(userRoot, major, detected = []) {
  const need = Number(major);
  if (!need || need < 16) return null;
  const found = [];
  try {
    for (const name of fs.readdirSync(jreRoot(userRoot))) {
      const m = name.match(/^jre-(\d+)/);
      if (!m) continue;
      const v = Number(m[1]);
      if (v < need) continue;
      const b = binOf(path.join(jreRoot(userRoot), name));
      if (b) found.push({ major: v, path: b });
    }
  } catch {}
  for (const j of detected) {
    const v = Number(j.major);
    if (v >= need && j.path) found.push({ major: v, path: j.path });
  }
  if (!found.length) return null;
  // 挑「刚好够用」的那份，别动辄上 25
  found.sort((a, b) => a.major - b.major);
  return found[0];
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const c = spawn(cmd, args, { ...opts, windowsHide: true });
    let err = '';
    c.stderr.on('data', (d) => { err += d.toString(); });
    c.on('error', reject);
    c.on('exit', (code) => (code === 0 ? resolve(true) : reject(new Error(err.trim() || `${cmd} 退出码 ${code}`))));
  });
}

async function extract(archive, dest) {
  fs.mkdirSync(dest, { recursive: true });
  if (archive.endsWith('.zip')) {
    // 优先用 adm-zip：不依赖系统 tar，Windows 上更稳
    try {
      const AdmZip = require('adm-zip');
      new AdmZip(archive).extractAllTo(dest, true);
      return;
    } catch {}
    // Windows 10/11 自带 bsdtar，可以解 zip；没有就退回 PowerShell
    try {
      await run('tar', ['-xf', archive, '-C', dest]);
      return;
    } catch {}
    await run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${archive}' -DestinationPath '${dest}' -Force`]);
    return;
  }
  await run('tar', ['-xzf', archive, '-C', dest]);
}

/** 解压后目录里通常是一层 jdk-xx-jre，摊平出来 */
function flatten(dest) {
  const entries = fs.readdirSync(dest, { withFileTypes: true }).filter((e) => e.isDirectory());
  if (entries.length === 1 && !binOf(dest)) {
    const inner = path.join(dest, entries[0].name);
    for (const f of fs.readdirSync(inner)) fs.renameSync(path.join(inner, f), path.join(dest, f));
    fs.rmdirSync(inner);
  }
}

/**
 * 确保有某个大版本的 JRE，没有就下载。
 * @returns {Promise<string>} java 可执行文件路径
 */
const inflight = new Map();

async function ensure(opts) {
  const key = `${opts.userRoot}|${opts.major}`;
  if (inflight.has(key)) return inflight.get(key);
  const promise = ensureInner(opts).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

async function ensureInner({ userRoot, major, onProgress = () => {}, onLog = () => {}, detected = [], signal = null }) {
  const have = installed(userRoot, major, detected);
  if (have) { onLog(`已经有 Java ${major}：${have}`); return have; }

  // 本机已经有一份更新的（内置 17 跑 1.17 绰绰有余），就别再下 16 了
  const newer = installedNewer(userRoot, major, detected);
  if (newer) {
    onLog(`本机已有 Java ${newer.major}，比需要的 Java ${major} 新，直接用：${newer.path}`);
    return newer.path;
  }

  const p = platform();
  const dir = path.join(jreRoot(userRoot), `jre-${major}`);

  // 优先用内置运行时：解压一次即可，完全不依赖网络
  const bundled = bundledArchive(major);
  if (bundled) {
    onLog(`发现内置 Java ${major}，直接解压（不用下载）`);
    onProgress(0.1, `解压内置 Java ${major}`);
    const tmp0 = path.join(jreRoot(userRoot), `_tmp-${major}`);
    fs.rmSync(tmp0, { recursive: true, force: true });
    await extract(bundled, tmp0);
    flatten(tmp0);
    if (!binOf(tmp0)) throw new Error(`内置 Java ${major} 解压失败，可能压缩包损坏`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.renameSync(tmp0, dir);
    onProgress(1, `内置 Java ${major} 就绪`);
    onLog(`Java ${major}（内置）安装完成：${dir}`);
    return binOf(dir);
  }

  // 没有正好这一版的内置包，就找「内置里够用的那一份」。
  // 典型例子：1.17 的版本 JSON 写 Java 16，但我们只内置了 8/17/21/25，
  // 以前会跑去 Adoptium 下 16 —— 人家早就不发 16 了，必然 404，用户干等一场。
  if (Number(major) >= 16) {
    const cands = [];
    for (const name of ['17', '21', '25']) {
      const v = Number(name);
      if (v < Number(major)) continue;
      if (bundledArchive(v)) cands.push(v);
    }
    cands.sort((a, b) => a - b);
    if (cands.length) {
      const pickMajor = cands[0];
      const archive = bundledArchive(pickMajor);
      const dest = path.join(jreRoot(userRoot), `jre-${pickMajor}`);
      onLog(`没有 Java ${major} 的安装包，改用内置的 Java ${pickMajor}（${major} 及以后的版本用它都能跑）`);
      onProgress(0.1, `解压内置 Java ${pickMajor}`);
      const tmp1 = path.join(jreRoot(userRoot), `_tmp-${pickMajor}`);
      fs.rmSync(tmp1, { recursive: true, force: true });
      await extract(archive, tmp1);
      flatten(tmp1);
      if (!binOf(tmp1)) throw new Error(`内置 Java ${pickMajor} 解压失败，可能压缩包损坏`);
      fs.rmSync(dest, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(tmp1, dest);
      onProgress(1, `内置 Java ${pickMajor} 就绪`);
      onLog(`Java ${pickMajor}（内置，替代 Java ${major}）就绪：${dest}`);
      return binOf(dest);
    }
  }

  const cache = path.join(userRoot, 'cache', `jre-${major}-${p.os}-${p.arch}.${p.kind}`);
  onLog(`没有 Java ${major}，正在自动下载 Temurin JRE ${major}（${p.os}/${p.arch}）`);

  const url = `${CDN}/${major}/hotspot?architecture=${p.arch}&image_type=jre&os=${p.os}&vendor=eclipse`;
  let direct = null;
  try {
    const info = await net.fetchJson([`${API}/${major}/hotspot?architecture=${p.arch}&image_type=jre&os=${p.os}&vendor=eclipse`]);
    const first = Array.isArray(info) && info[0];
    direct = first && first.binary && first.binary.package && first.binary.package.link;
  } catch {}

  const ac = new AbortController();
  // 外层（版本安装 / 设置页）的取消信号要能一路传到这儿的下载：
  // 否则玩家点了取消，Java 安装包还在后台默默下完。
  const relay = () => ac.abort();
  if (signal) {
    if (signal.aborted) throw new Error('下载已取消');
    signal.addEventListener('abort', relay, { once: true });
  }
  try {
    await net.download([direct, url].filter(Boolean), cache, {
      minSize: 20 * 1024 * 1024,
      timeout: 900000,
      signal: ac.signal,
      onProgress: (prog) => onProgress(prog * 0.9, '下载 Java 运行时'),
    });
  } catch (err) {
    ac.abort();
    try { fs.unlinkSync(`${cache}.part`); } catch {}
    try { fs.unlinkSync(cache); } catch {}
    if (/已取消|abort/i.test(err.message || '')) throw new Error('下载已取消');
    throw new Error(`下载 Java ${major} 失败（${err.message}）`);
  } finally {
    if (signal) signal.removeEventListener('abort', relay);
  }
  const st = fs.existsSync(cache) ? fs.statSync(cache) : { size: 0 };
  if (!st.size || st.size < 5 * 1024 * 1024) {
    try { fs.unlinkSync(cache); } catch {}
    throw new Error(`Java ${major} 安装包下载不完整（${Math.round(st.size / 1024)} KB），已清掉，可以重试`);
  }

  const tmp = path.join(jreRoot(userRoot), `_tmp-${major}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  onLog('正在解压 Java 运行时');
  await extract(cache, tmp);
  flatten(tmp);

  const bin = binOf(tmp);
  if (!bin) {
    try { fs.unlinkSync(cache); } catch {}
    throw new Error('Java 解压后没找到 bin/java，安装包可能损坏，已清掉缓存，可以重试');
  }

  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.renameSync(tmp, dir);
  onProgress(1, 'Java 已就绪');
  onLog(`Java ${major} 安装完成：${dir}`);
  return binOf(dir) || path.join(dir, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
}

/** 从「1.20.1」「26.1.2」「fabric-loader-0.15.11-1.20.1」这类字符串里挑出 MC 版本段 */
function pickVersionToken(mcVersion) {
  const v = String(mcVersion || '');
  const looksMc = (t) => { const a = Number(t.split('.')[0]); return a === 1 || a >= 20; };
  const m = v.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (m && looksMc(m[0])) return m[0];
  const toks = v.match(/\d+\.\d+(?:\.\d+)?/g) || [];
  return toks.find((t) => t.startsWith('1.')) || toks.find(looksMc) || '';
}

/** 按 MC 版本推需要的 Java 大版本（和官方 launcher 的规则一致） */
function majorFor(mcVersion) {
  const picked = pickVersionToken(mcVersion);
  const m = picked && picked.match(/^(\d+)\.(\d+)/);
  if (!m) return 17;
  const a = Number(m[1]);
  const b = Number(m[2]);
  // 2025 起换成了年份式版本号（25.x / 26.x，如 26.1.2）。
  // 这里给的是「最低能用」的猜测：21。真正该用哪个 Java 由版本 JSON 的 javaVersion 说了算；
  // JSON 没写时，调用方会对年份式版本优先挑本机最高的一份 Java（内置的 25 才排得上用场）。
  // 以前这里只认 1.x，26.x 会一路掉到 return 8，拿 Java 8 去启动会直接崩。
  if (a > 1) return 21;
  if (a >= 1 && b >= 20) {
    // 1.20.5 起要 21；1.20.0~1.20.4 用 17
    const parts = picked.split('.').map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x));
    if (parts[1] === 20 && (parts[2] || 0) >= 5) return 21;
    if (parts[1] >= 21) return 21;
    return 17;
  }
  if (b === 17 || b === 18) return 17;
  if (b === 16) return 16;
  return 8;
}

/** 年份式版本号（25.x / 26.x）：这类版本没有稳定文档，选 Java 时偏向本机最新的一份 */
function isYearBased(mcVersion) {
  const picked = pickVersionToken(mcVersion);
  return !!picked && Number(picked.split('.')[0]) >= 25;
}

module.exports = { ensure, installed, installedNewer, majorFor, isYearBased, jreRoot, platform, vendorDirs, bundledArchive, binOf };
