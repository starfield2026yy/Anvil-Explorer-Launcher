// CurseForge 内容源：需要用户自填 API Key（application/x-api-key）
// 只做搜索 / 版本 / 下载 / 前置名，不引入任何第三方启动器代码
const net = require('./net');

const BASE = 'https://api.curseforge.com/v1';
const GAME_ID = 432;

const CLASS_ID = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  shader: 6552,
};

const LOADER_ID = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6,
};

function key(cfg) {
  const k = (cfg && cfg.curseforgeKey) || '';
  if (!k) throw new Error('CurseForge 需要 API Key，先去设置里填一个（curseforge.com 开发者后台免费申请）');
  return k;
}

async function api(cfg, pathAndQuery) {
  const res = await fetch(BASE + pathAndQuery, {
    headers: { 'x-api-key': key(cfg), Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`CurseForge 返回 ${res.status}${res.status === 403 ? '（API Key 无效或没有权限）' : ''}`);
  return res.json();
}

function fileUrl(f) {
  if (f.downloadUrl) return f.downloadUrl;
  const id = String(f.id);
  const head = id.slice(0, id.length - 3);
  const tail = id.slice(-3);
  return `https://mediafilez.forgecdn.net/files/${head}/${tail}/${encodeURIComponent(f.fileName)}`;
}

function pickIcon(m) {
  return (m.logo && (m.logo.thumbnailUrl || m.logo.url)) || '';
}

async function search(cfg, { query = '', kind = 'mod', gameVersion = '', loader = '', limit = 24, index = 0 } = {}) {
  const qs = new URLSearchParams({
    gameId: String(GAME_ID),
    classId: String(CLASS_ID[kind] || 6),
    searchFilter: query,
    sortField: query ? '1' : '6',
    sortOrder: 'desc',
    pageSize: String(limit),
    index: String(index),
  });
  if (gameVersion) qs.set('gameVersion', gameVersion);
  if (loader && LOADER_ID[loader]) qs.set('modLoaderType', String(LOADER_ID[loader]));
  const data = await api(cfg, '/mods/search?' + qs.toString());
  const hits = (data.data || []).map((m) => ({
    id: String(m.id),
    slug: m.slug,
    title: m.name,
    description: (m.summary || '').replace(/\n+/g, ' '),
    icon: pickIcon(m),
    downloads: m.downloadCount || 0,
    author: (m.authors && m.authors[0] && m.authors[0].name) || '',
    categories: (m.categories || []).map((c) => c.name),
    loaders: (m.latestFilesIndexes || []).map((x) => x.modLoader).filter(Boolean),
    source: 'curseforge',
  }));
  return { total: data.pagination ? data.pagination.totalCount : hits.length, hits };
}

async function files(cfg, { modId, kind = 'mod', gameVersion = '', loader = '' } = {}) {
  const qs = new URLSearchParams({ pageSize: '40', index: '0' });
  if (gameVersion) qs.set('gameVersion', gameVersion);
  if (loader && LOADER_ID[loader]) qs.set('modLoaderType', String(LOADER_ID[loader]));
  const data = await api(cfg, `/mods/${modId}/files?` + qs.toString());
  return (data.data || []).map((f) => ({
    id: String(f.id),
    versionNumber: f.displayName || f.fileName,
    releaseType: f.releaseType === 1 ? 'release' : f.releaseType === 2 ? 'beta' : 'alpha',
    gameVersions: f.gameVersions || [],
    loaders: [],
    fileName: f.fileName,
    size: f.fileLength,
    url: fileUrl(f),
    dependencies: (f.dependencies || []).filter((d) => d.relationType === 3).map((d) => ({ projectId: String(d.modId), type: 'required' })),
    source: 'curseforge',
  }));
}

/** 前置名（CF 只有 modId，得再查一次） */
async function depInfo(cfg, ids) {
  if (!ids.length) return [];
  const data = await api(cfg, '/mods?' + ids.map((id) => `modIds=${id}`).join('&'));
  return (data.data || []).map((m) => ({ projectId: String(m.id), title: m.name, icon: pickIcon(m), slug: m.slug }));
}

/**
 * 递归展开必需前置（含前置的前置）。CF 的 file.dependencies 只给 modId，
 * 得自己按当前游戏版本 / 加载器挑一个文件，再读那个文件的 dependencies 往下走。
 * 结果里带 fileName / url，可以直接拿来下载；depth 用来在界面上标「二级前置」。
 */
async function depTree(cfg, { version, gameVersion = '', loader = '', maxDepth = 4 } = {}) {
  const out = [];
  const seen = new Set();
  const infoCache = new Map();

  async function infoOf(id) {
    if (infoCache.has(id)) return infoCache.get(id);
    let row = { projectId: id, title: id, icon: '', slug: '' };
    try {
      const r = await depInfo(cfg, [id]);
      if (r[0]) row = { ...r[0], projectId: id };
    } catch {}
    infoCache.set(id, row);
    return row;
  }

  async function walk(file, depth) {
    if (!file || depth > maxDepth) return;
    const deps = (file.dependencies || []).filter((d) => d.projectId);
    for (const d of deps) {
      if (seen.has(d.projectId)) continue;
      seen.add(d.projectId);
      const meta = await infoOf(d.projectId);
      let f = null;
      try {
        const list = await files(cfg, { modId: d.projectId, gameVersion, loader });
        f = list[0] || null;
      } catch {}
      out.push({
        projectId: d.projectId,
        title: meta.title,
        icon: meta.icon,
        slug: meta.slug || '',
        depth,
        // 没找到适配当前实例的文件时 fileName 为空，界面会标「找不到适配版本」
        fileName: f ? f.fileName : '',
        file: f,
      });
      if (f) await walk(f, depth + 1);
    }
  }

  await walk(version, 1);
  return out;
}

async function download(file, dest, onProgress) {
  return net.download(file.url, dest, { size: file.size || null, onProgress });
}

module.exports = { search, files, depInfo, depTree, download, CLASS_ID };
