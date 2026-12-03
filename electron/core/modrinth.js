// Modrinth 内容市场：模组 / 资源包 / 光影的搜索与下载
// 直接用官方公开 API，不需要 key；所有请求带一个可识别的 UA，这是 Modrinth 的规则要求
const fs = require('fs');
const path = require('path');
const net = require('./net');

const API = 'https://api.modrinth.com/v2';
const UA = 'AnvilExplorerLauncher/0.1.0 (AEL; launcher client)';

const KIND_FOLDER = {
  mod: 'mods',
  resourcepack: 'resourcepacks',
  shader: 'shaderpacks',
};

async function api(pathname, params = {}) {
  const url = new URL(API + pathname);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    url.searchParams.set(k, v);
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Modrinth 返回 ${res.status}`);
  return res.json();
}

/** 搜索：kind=mod|resourcepack|shader，可按游戏版本与加载器过滤 */
async function search({ query = '', kind = 'mod', gameVersion = '', loader = '', limit = 20, offset = 0 } = {}) {
  const facets = [];
  if (kind) facets.push([`project_type:${kind}`]);
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  if (loader && (kind === 'mod' || kind === 'shader')) facets.push([`categories:${loader}`]);

  const data = await api('/search', {
    query,
    limit,
    offset,
    index: query ? 'relevance' : 'downloads',
    facets: facets.length ? JSON.stringify(facets) : undefined,
  });

  return {
    total: data.total_hits,
    hits: (data.hits || []).map((h) => ({
      id: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      icon: h.icon_url,
      downloads: h.downloads,
      author: h.author,
      categories: h.categories,
      versions: h.versions,
      source: 'modrinth',
    })),
  };
}

/** 某个项目在某实例条件下可用的版本（按发布时间倒序） */
async function versions(projectId, { gameVersion = '', loader = '', kind = 'mod' } = {}) {
  const all = await api(`/project/${encodeURIComponent(projectId)}/version`);
  return (all || [])
    .filter((v) => (gameVersion ? v.game_versions.includes(gameVersion) : true))
    .filter((v) => {
      if (kind !== 'mod' || !loader) return true;
      const targets = (v.loaders || []).map((l) => l.toLowerCase());
      if (loader === 'vanilla') return targets.includes('vanilla') || targets.length === 0;
      return targets.includes(loader);
    })
    .sort((a, b) => new Date(b.date_published) - new Date(a.date_published))
    .map((v) => ({
      id: v.id,
      name: v.name,
      versionNumber: v.version_number,
      releaseType: v.version_type,
      gameVersions: v.game_versions,
      loaders: v.loaders,
      fileName: (v.files || []).find((f) => f.primary)?.filename || v.files?.[0]?.filename,
      file: (v.files || []).find((f) => f.primary) || v.files?.[0],
      dependencies: (v.dependencies || []).map((d) => ({ projectId: d.project_id, type: d.dependency_type })),
    }))
    .filter((v) => v.file);
}

/** 把选中的版本文件下到对应目录（mods / resourcepacks / shaderpacks） */
async function install({ gameDir, kind, version, onProgress = null }) {
  const folder = KIND_FOLDER[kind];
  if (!folder) throw new Error('未知的内容类型：' + kind);
  if (!version || !version.file) throw new Error('这个版本没有可下载的文件');

  const dir = path.join(gameDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, version.file.filename);

  await net.download([version.file.url], dest, {
    sha1: version.file.hashes?.sha1 || null,
    size: version.file.size || null,
    onProgress: (p) => onProgress && onProgress(p, `下载 ${version.file.filename}`),
  });

  return { path: dest, folder, fileName: version.file.filename };
}

/** 已安装内容列表（只读文件名与大小，用于界面展示） */
function list(gameDir, kind) {
  const folder = KIND_FOLDER[kind];
  if (!folder) return [];
  const dir = path.join(gameDir, folder);
  try {
    return fs.readdirSync(dir)
      .filter((f) => !f.startsWith('.'))
      .map((f) => {
        const p = path.join(dir, f);
        const st = fs.statSync(p);
        return { fileName: f, size: st.size, mtime: st.mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

function remove(gameDir, kind, fileName) {
  const folder = KIND_FOLDER[kind];
  if (!folder) throw new Error('未知类型');
  const p = path.join(gameDir, folder, path.basename(fileName));
  if (!fs.existsSync(p)) throw new Error('文件不存在');
  fs.rmSync(p, { force: true });
  return true;
}


/** 单个版本的完整信息（含依赖） */
async function version(versionId) {
  return api(`/version/${encodeURIComponent(versionId)}`);
}

/** 批量取项目信息（图标、标题、slug），用于依赖展示 */
async function projects(ids) {
  if (!ids || !ids.length) return [];
  const data = await api('/projects', { ids: JSON.stringify(ids) });
  return (data || []).map((p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    icon: p.icon_url,
    projectType: p.project_type,
  }));
}

/** 某个版本的依赖列表（只保留 required） */
async function dependencies(versionId) {
  const v = await version(versionId);
  const deps = (v.dependencies || []).filter((d) => d.dependency_type === 'required' && d.project_id);
  if (!deps.length) return [];
  const info = await projects(deps.map((d) => d.project_id));
  return deps.map((d) => {
    const p = info.find((x) => x.id === d.project_id) || {};
    return {
      projectId: d.project_id,
      versionId: d.version_id || null,
      title: p.title || d.project_id,
      icon: p.icon || '',
      slug: p.slug || '',
    };
  });
}


/** 递归展开必需依赖（含前置的前置），返回扁平列表，带深度标记 */
async function dependencyTree(versionId, { maxDepth = 3 } = {}) {
  const seen = new Set();
  const out = [];

  async function walk(vid, depth) {
    if (!vid || depth > maxDepth || seen.has(vid)) return;
    seen.add(vid);
    let v;
    try { v = await version(vid); } catch { return; }
    const deps = (v.dependencies || []).filter((d) => d.dependency_type === 'required' && d.project_id);
    if (!deps.length) return;
    const info = await projects(deps.map((d) => d.project_id));
    for (const d of deps) {
      const p = info.find((x) => x.id === d.project_id) || {};
      if (seen.has(d.project_id)) continue;
      seen.add(d.project_id);
      out.push({
        projectId: d.project_id,
        versionId: d.version_id || null,
        title: p.title || d.project_id,
        icon: p.icon || '',
        slug: p.slug || '',
        depth,
      });
      if (d.version_id) await walk(d.version_id, depth + 1);
    }
  }

  await walk(versionId, 1);
  return out;
}

/** 单个项目，handle 可以是 id 或 slug */
async function project(handle) {
  const p = await api('/project/' + encodeURIComponent(handle));
  return { id: p.id, title: p.title, icon: p.icon_url, slug: p.slug, description: p.description };
}

module.exports = { search, versions, install, list, remove, version, projects, project, dependencies, dependencyTree, KIND_FOLDER };
