// 陶瓦联机（Terracotta）：以独立进程 + 本机 HTTP API 的方式接入
// 陶瓦联机是 Burning_TNT 的第三方开源项目（AGPL-3.0），底层基于 EasyTier。
// 本启动器仅通过其公开的 HTTP API 交互，不修改其二进制。
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const net = require('./net');

const REPO = 'https://api.github.com/repos/burningtnt/Terracotta/releases/latest';
const FALLBACK_TAG = 'v0.4.2';
/**
 * 内核版本为什么要能选：
 * v0.4.2 的发行说明里有一句「移除对 TerracottaLegacy 和 PCL2CE 房间格式的支持」（PR #118）。
 * 也就是说 0.4.2 只能和同样跑 0.4.2 的人开黑，跟还在用旧房间格式的启动器（FCL 等）互相看不见房间。
 * 0.4.1 两种格式都认，所以**默认用 0.4.1**；确认对方也是新内核时再切 0.4.2。
 */
const KERNELS = {
  '0.4.1': { tag: 'v0.4.1', note: '兼容 FCL / PCL2CE 等旧房间格式，默认' },
  '0.4.2': { tag: 'v0.4.2', note: '最新内核，已移除旧房间格式支持，只能与 0.4.2 互连' },
};
const DEFAULT_KERNEL = '0.4.1';

function kernelOf(v) {
  const k = String(v || '').replace(/^v/, '');
  return KERNELS[k] ? k : DEFAULT_KERNEL;
}
const ATTR = '联机由 Terracotta | 陶瓦联机（Burning_TNT，AGPL-3.0）提供';

let proc = null;
let port = 0;
let starting = null;

function osName() {
  return { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] || 'linux';
}
function archName() {
  return { x64: 'x86_64', arm64: 'arm64', ia32: 'x86' }[process.arch] || 'x86_64';
}
function assetName(tag) {
  const v = tag.replace(/^v/, '');
  return `terracotta-${v}-${osName()}-${archName()}-pkg.tar.gz`;
}

function binDir(userData) { return path.join(userData, 'bin'); }
/** 每个内核版本一个文件名：切版本不用重新下载，也不会互相覆盖 */
function binPath(userData, kernel) {
  const k = kernelOf(kernel);
  const base = process.platform === 'win32' ? `terracotta-${k}.exe` : `terracotta-${k}`;
  return path.join(binDir(userData), base);
}

async function resolveAsset() {
  try {
    const res = await fetch('https://api.github.com/repos/burningtnt/Terracotta/releases', {
      headers: { 'User-Agent': 'AnvilExplorerLauncher', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const list = await res.json();
      const rel = (Array.isArray(list) ? list : []).find((r) => !r.draft && !r.prerelease) || (Array.isArray(list) ? list[0] : null);
      if (rel) {
        const want = assetName(rel.tag_name);
        const hit = (rel.assets || []).find((a) => a.name === want)
          || (rel.assets || []).find((a) => a.name.includes(osName()) && a.name.includes(archName()) && /pkg\.tar\.gz$/.test(a.name));
        if (hit) return { tag: rel.tag_name, url: hit.browser_download_url, name: hit.name };
      }
    }
  } catch {}

  // API 被限流（403）时，改用发行页 HTML 里的资产列表，拿到真实文件名再下载
  try {
    const tag = await latestTag();
    const names = await listAssets(tag);
    const want = assetName(tag);
    const hit = names.find((n) => n === want)
      || names.find((n) => n.includes(`-${osName()}-`) && n.includes(archName()) && /pkg\.tar\.gz$/.test(n))
      || names.find((n) => n.includes(`-${osName()}-`) && /pkg\.tar\.gz$/.test(n));
    if (hit) return { tag, name: hit, url: `https://github.com/burningtnt/Terracotta/releases/download/${tag}/${hit}` };
  } catch {}

  const tag = FALLBACK_TAG;
  return {
    tag,
    name: assetName(tag),
    url: `https://github.com/burningtnt/Terracotta/releases/download/${tag}/${assetName(tag)}`,
  };
}

/** /releases/latest 会 302 到具体 tag，不需要 API token */
async function latestTag() {
  const res = await fetch('https://github.com/burningtnt/Terracotta/releases/latest', {
    redirect: 'manual',
    headers: { 'User-Agent': 'AnvilExplorerLauncher' },
    signal: AbortSignal.timeout(15000),
  });
  const loc = res.headers.get('location') || '';
  const m = loc.match(/\/tag\/([^/]+)$/);
  if (m) return m[1];
  const r2 = await fetch('https://github.com/burningtnt/Terracotta/releases/latest', {
    headers: { 'User-Agent': 'AnvilExplorerLauncher' },
    signal: AbortSignal.timeout(15000),
  });
  const html = await r2.text();
  const m2 = html.match(/\/releases\/tag\/([^"']+)/);
  if (!m2) throw new Error('拿不到陶瓦最新发行版本号');
  return m2[1];
}

/** 从发行页的 expanded_assets 片段里抓文件名 */
async function listAssets(tag) {
  const res = await fetch(`https://github.com/burningtnt/Terracotta/releases/expanded_assets/${tag}`, {
    headers: { 'User-Agent': 'AnvilExplorerLauncher' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`expanded_assets ${res.status}`);
  const html = await res.text();
  const names = [...html.matchAll(/\/releases\/download\/[^/]+\/([^"']+)/g)].map((m) => m[1]);
  if (!names.length) throw new Error('发行页里没找到资产');
  return names;
}

/** 极简 tar.gz 解包：发行包里只有一个可执行文件，够用 */
function extractTarGz(buffer) {
  const tar = zlib.gunzipSync(buffer);
  const out = [];
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*/, '').trim();
    if (!name) break;
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*/, '').trim();
    const sizeField = header.subarray(124, 136).toString('utf8').replace(/\0.*/, '').trim();
    const size = parseInt(sizeField, 8) || 0;
    const type = header[156] === 0x30 || header[156] === 0 ? 'file' : String.fromCharCode(header[156]);
    const full = prefix ? path.posix.join(prefix, name) : name;
    const data = tar.subarray(offset + 512, offset + 512 + size);
    if (type === 'file' && size > 0) out.push({ name: full, data });
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

/** GitHub 在国内经常连不上（fetch failed），套一层加速镜像再兜底 */
function mirrorUrls(url) {
  const list = [url];
  for (const base of ['https://ghproxy.net/', 'https://gh-proxy.com/', 'https://mirror.ghproxy.com/']) {
    list.push(base + url);
  }
  return list;
}

/** 启动器内置的内核包（打包时放在 resources/vendor/terracotta） */
function bundledPackage(kernel) {
  const k = kernelOf(kernel);
  const dirs = [];
  if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'vendor', 'terracotta'));
  dirs.push(path.join(__dirname, '..', '..', 'vendor', 'terracotta'));
  for (const dir of dirs) {
    let list = [];
    try { list = fs.readdirSync(dir); } catch { continue; }
    const re = /^terracotta-.*(windows|win).*(pkg\.tar\.gz|tar\.gz|zip)$/i;
    const near = (n) => n.includes(`-${k}-`) || n.includes(`-${k}.`);
    const hit = list.find((n) => re.test(n) && near(n)) || list.find(re);
    if (hit) return path.join(dir, hit);
  }
  return null;
}

/** 把发行包里的文件都落到内核目录（exe 旁边的 DLL 也要，否则可能缺 VCRUNTIME140） */
function unpackTo(files, dest, kernel) {
  const dir = path.dirname(dest);
  fs.mkdirSync(dir, { recursive: true });
  const k = kernelOf(kernel);
  const bin = files.find((f) => /terracotta/i.test(f.name) && /\.exe$/i.test(f.name))
    || files.find((f) => /terracotta/i.test(f.name) && !f.name.endsWith('.txt'))
    || files[0];
  if (!bin) throw new Error('这个压缩包里没找到 terracotta 可执行文件');
  fs.writeFileSync(dest, bin.data);
  for (const f of files) {
    if (f === bin) continue;
    const base = path.basename(f.name);
    if (!base || /=/.test(base)) continue; // 跳过 pax 元数据之类的伪条目
    if (!/\.(dll|so|dylib|json|txt)$/i.test(base)) continue;
    try { fs.writeFileSync(path.join(dir, base), f.data); } catch {}
  }
  try { fs.chmodSync(dest, 0o755); } catch {}
  return dest;
}

/** 手动导入内核：玩家自己从 GitHub 下好 tar.gz 或 exe 放进来 */
function importKernel(userData, srcPath, kernel) {
  const dest = binPath(userData, kernel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const name = path.basename(srcPath).toLowerCase();
  if (/\.tar\.gz$|\.tgz$/.test(name)) {
    unpackTo(extractTarGz(fs.readFileSync(srcPath)), dest, kernel);
  } else {
    fs.copyFileSync(srcPath, dest);
  }
  try { fs.chmodSync(dest, 0o755); } catch {}
  return dest;
}

/** 下载陶瓦内核（约 10MB，只在第一次联机时跑一次） */
async function ensureBinary(userData, kernel, onProgress = () => {}, onLog = () => {}) {
  const k = kernelOf(kernel);
  const dest = binPath(userData, k);
  if (fs.existsSync(dest)) {
    const st = fs.statSync(dest);
    // 之前失败留下的半截文件直接扔掉，否则会一直“联机没起来”
    if (st.size > 1024 * 1024) return dest;
    try { fs.unlinkSync(dest); } catch {}
  }
  // 内置内核优先：不用联网也能联机
  const bundled = bundledPackage(k);
  if (bundled) {
    onLog(`使用内置陶瓦内核 ${k}（${KERNELS[k].note}）`);
    try { importKernel(userData, bundled, k); } catch (err) { onLog('内置内核解包失败：' + err.message); }
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1024 * 1024) { onProgress(1, '内置内核就绪'); return dest; }
  }

  const asset = { tag: KERNELS[k].tag, name: assetName(KERNELS[k].tag),
    url: `https://github.com/burningtnt/Terracotta/releases/download/${KERNELS[k].tag}/${assetName(KERNELS[k].tag)}` };
  const tmp = `${dest}.pkg.tar.gz`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  onProgress(0, `正在下载陶瓦联机内核 ${asset.tag}`);

  let buf = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await net.download(mirrorUrls(asset.url), tmp, {
        timeout: 600000,
        minSize: 1024 * 1024,
        onProgress: (p) => onProgress(p * 0.9, '下载陶瓦联机内核'),
      });
      buf = fs.readFileSync(tmp);
      // gzip 末尾截断时 gunzip 才会报 "invalid distance code"，先校验再解
      zlib.gunzipSync(buf);
      break;
    } catch (err) {
      buf = null;
      try { fs.unlinkSync(tmp); } catch {}
      if (attempt === 1) {
        const size = fs.existsSync(tmp) ? fs.statSync(tmp).size : 0;
        throw new Error(`陶瓦内核下载失败（${err.message}）。GitHub 可能被墙，可点「手动导入」选一个 terracotta 压缩包，或自己下好放到 ${dest}`);
      }
    }
  }

  unpackTo(extractTarGz(buf), dest, k);
  try { fs.unlinkSync(tmp); } catch {}
  onProgress(1, '内核就绪');
  return dest;
}

function readPortFile(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8').trim();
    if (!raw) return 0;
    const json = JSON.parse(raw);
    return Number(json.port) || 0;
  } catch { return 0; }
}

/** 启动陶瓦进程，等待它把端口写进握手文件 */
let runningKernel = '';

async function start(userData, kernel, onLog = () => {}) {
  const k = kernelOf(kernel);
  // 换内核版本必须重启进程，否则界面显示切了、实际还是旧的在跑
  if (runningKernel && runningKernel !== k) { await shutdown(); }
  if (port) {
    const ok = await ping(port);
    if (ok) return port;
    port = 0;
  }
  if (starting) return starting;

  starting = (async () => {
    const bin = await ensureBinary(userData, k, () => {}, onLog);
    runningKernel = k;
    const portFile = path.join(userData, 'terracotta-port.json');
    try { fs.unlinkSync(portFile); } catch {}

    onLog('正在启动陶瓦联机内核');
    proc = spawn(bin, ['--hmcl', portFile], {
      cwd: path.join(userData, 'bin'),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
    });
    proc.stdout.on('data', (d) => onLog(d.toString().trimEnd()));
    proc.stderr.on('data', (d) => onLog(d.toString().trimEnd()));
    proc.on('exit', (c) => { onLog(`陶瓦内核已退出（${c}）`); proc = null; port = 0; });

    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const p = readPortFile(portFile);
      if (p && (await ping(p))) { port = p; return port; }
      await new Promise((r) => setTimeout(r, 250));
    }
    runningKernel = '';
    throw new Error('陶瓦联机内核启动超时，可以稍后重试');
  })();

  try { return await starting; } finally { starting = null; }
}

async function ping(p) {
  try {
    const res = await fetch(`http://127.0.0.1:${p}/meta`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch { return false; }
}

async function api(p, route, query) {
  const url = new URL(`http://127.0.0.1:${p}${route}`);
  for (const [k, v] of Object.entries(query || {})) {
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
    else if (v !== undefined && v !== null && v !== '') url.searchParams.append(k, v);
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (res.status === 204) return {};
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`陶瓦接口返回 ${res.status}${text ? '：' + text.slice(0, 120) : ''}`);
  }
  const text = await res.text();
  try { return JSON.parse(text); } catch { return {}; }
}

const state = (p) => api(p, '/state');
const meta = (p) => api(p, '/meta');
const hostRoom = (p, { player, room, nodes }) => api(p, '/state/scanning', { player, room, public_nodes: nodes || [] });
const joinRoom = (p, { player, room, nodes }) => api(p, '/state/guesting', { player, room, public_nodes: nodes || [] });
const reset = (p) => api(p, '/state/ide');
const log = (p) => api(p, '/log', { fetch: true });
const stop = (p) => api(p, '/panic', { peaceful: true });

async function shutdown() {
  if (port) { try { await stop(port); } catch {} }
  port = 0;
  runningKernel = '';
  if (proc) { try { proc.kill(); } catch {} proc = null; }
}

module.exports = { KERNELS, DEFAULT_KERNEL, kernelOf,
  ensureBinary, start, state, meta, hostRoom, joinRoom, reset, log, shutdown, ATTR, binPath, importKernel,
};
