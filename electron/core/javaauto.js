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

async function ensureInner({ userRoot, major, onProgress = () => {}, onLog = () => {}, detected = [] }) {
  const have = installed(userRoot, major, detected);
  if (have) { onLog(`已经有 Java ${major}：${have}`); return have; }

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

/** 按 MC 版本推需要的 Java 大版本（和官方 launcher 的规则一致） */
function majorFor(mcVersion) {
  const v = String(mcVersion || '');
  const m = v.match(/^(\d+)\.(\d+)/);
  if (!m) return 17;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a >= 1 && b >= 20) {
    // 1.20.5 起要 21；1.20.0~1.20.4 用 17
    const parts = v.split('.').map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x));
    if (parts[1] === 20 && (parts[2] || 0) >= 5) return 21;
    if (parts[1] >= 21) return 21;
    return 17;
  }
  if (b === 17 || b === 18) return 17;
  if (b === 16) return 16;
  return 8;
}

module.exports = { ensure, installed, majorFor, jreRoot, platform, vendorDirs, bundledArchive, binOf };
