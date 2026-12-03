// 下载内置运行时（Windows x64）：Java 8/17/21/25 的 Temurin JRE + 陶瓦联机内核
// 用法：node scripts/fetch-vendor.js
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'vendor');
const JRE = ['8', '17', '21', '25'];
const TERRACOTTA = 'https://github.com/burningtnt/Terracotta/releases/download/v0.4.2/terracotta-0.4.2-windows-x86_64-pkg.tar.gz';

async function download(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let loaded = 0;
  const { Readable } = require('stream');
  const { pipeline } = require('stream/promises');
  const body = Readable.fromWeb(res.body);
  body.on('data', (c) => {
    loaded += c.length;
    if (total) process.stdout.write(`\r${path.basename(dest)} ${Math.round((loaded / total) * 100)}%   `);
  });
  await pipeline(body, fs.createWriteStream(dest));
  process.stdout.write('\n');
}

(async () => {
  for (const major of JRE) {
    const out = path.join(ROOT, 'java', `jre-${major}-win-x64.zip`);
    if (fs.existsSync(out) && fs.statSync(out).size > 5 * 1024 * 1024) { console.log(`已有 Java ${major}`); continue; }
    const list = await fetch(`https://api.adoptium.net/v3/assets/latest/${major}/hotspot?os=windows&architecture=x64&image_type=jre`).then((r) => r.json());
    await download(list[0].binary.package.link, out);
  }
  const tc = path.join(ROOT, 'terracotta', path.basename(TERRACOTTA));
  if (!fs.existsSync(tc)) await download(TERRACOTTA, tc);
  console.log('内置运行时准备完成');
})().catch((e) => { console.error(e); process.exit(1); });
