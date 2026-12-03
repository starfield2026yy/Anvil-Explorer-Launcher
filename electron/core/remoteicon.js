// 本地 jar/zip -> 远程项目图标（学 FCL 的思路：按文件 sha1 去 Modrinth 反查 project）
// 只调用公开 API，代码自写；结果按 sha1 缓存，失败也缓存（负缓存）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const API = 'https://api.modrinth.com/v2';
const CACHE_TTL = 7 * 24 * 3600 * 1000;
const NEG_TTL = 6 * 3600 * 1000;

let cacheFile = null;
let cache = {};

function init(file) {
  if (cacheFile === file) return;
  cacheFile = file;
  try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { cache = {}; }
}

let saveTimer = null;
function persist() {
  if (!cacheFile) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(cache));
    } catch {}
  }, 1200);
}

const hashJobs = new Map();
function sha1File(file) {
  if (hashJobs.has(file)) return hashJobs.get(file);
  const p = new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });
  hashJobs.set(file, p);
  p.finally(() => hashJobs.delete(file));
  return p;
}

async function j(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'AEL/1.0 (launcher; +https://github.com/)' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

/** 单个文件反查：返回 {title, icon, slug, projectId} 或 null */
async function lookup(filePath) {
  let sha1;
  try { sha1 = await sha1File(filePath); } catch { return null; }

  const hit = cache[sha1];
  const now = Date.now();
  if (hit && now - hit.t < (hit.icon ? CACHE_TTL : NEG_TTL)) return hit.icon ? hit : null;

  try {
    // Modrinth：/version_file/{hash}?algorithm=sha1（模组、资源包、光影都适用）
    const v = await j(`${API}/version_file/${sha1}?algorithm=sha1`);
    if (!v || !v.project_id) throw new Error('not found');
    const p = await j(`${API}/project/${v.project_id}`);
    const out = {
      t: now,
      title: p.title || '',
      icon: p.icon_url || '',
      slug: p.slug || '',
      projectId: p.project_id || v.project_id,
      source: 'modrinth',
    };
    cache[sha1] = out;
    persist();
    return out;
  } catch {
    cache[sha1] = { t: now, icon: '' };
    persist();
    return null;
  }
}

/** 并发查一批，任一失败不影响其它 */
async function lookupMany(files, { concurrency = 4, timeout = 9000 } = {}) {
  const out = [];
  let i = 0;
  const deadline = Date.now() + timeout;
  async function worker() {
    while (i < files.length && Date.now() < deadline) {
      const f = files[i++];
      try {
        const r = await lookup(f.path);
        if (r) out.push({ fileName: f.fileName, ...r });
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
  return out;
}

module.exports = { init, lookup, lookupMany };
