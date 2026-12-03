// 读取 mods / 资源包 / 光影里的元信息，给列表提供封面、名称、版本、简介
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const cache = new Map(); // path -> { mtime, meta }

function dataUrl(buf, name) {
  const ext = path.extname(name || '').toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.gif' ? 'image/gif' : 'image/png';
  if (!buf || buf.length > 700 * 1024) return '';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function pickIcon(zip, candidates) {
  for (const c of candidates) {
    if (!c) continue;
    const clean = String(c).replace(/^\/+/, '');
    const entry = zip.getEntry(clean);
    if (entry && !entry.isDirectory) {
      try { return dataUrl(entry.getData(), clean); } catch {}
    }
  }
  // 兜底找根目录下第一个 png/jpg
  const names = zip.getEntries().filter((e) => !e.isDirectory && /^[^/]+\.(png|jpg|jpeg)$/i.test(e.entryName));
  if (names.length) {
    try { return dataUrl(names[0].getData(), names[0].entryName); } catch {}
  }
  return '';
}

/** 从 [[mods]] 段里粗解析 TOML（只取列表页需要的字段） */
function parseToml(text) {
  const block = text.split(/\[\[mods\]\]/)[1] || text;
  const get = (key) => {
    const m = block.match(new RegExp(`^\\s*${key}\\s*=\\s*(['"])([^'"]*)\\1`, 'm'));
    if (m) return m[2];
    const multi = block.match(new RegExp(`^\\s*${key}\\s*=\\s*'''([\\s\\S]*?)'''`, 'm'));
    return multi ? multi[1].trim() : '';
  };
  return {
    modId: get('modId'),
    name: get('displayName') || get('modId'),
    version: get('version'),
    description: get('description'),
    icon: get('logoFile'),
  };
}

function readMod(zip, fileName) {
  // Fabric
  const fmj = zip.getEntry('fabric.mod.json');
  if (fmj) {
    try {
      const j = JSON.parse(fmj.getData().toString('utf8'));
      const iconCand = typeof j.icon === 'string' ? j.icon : j.icon && (j.icon['128'] || j.icon['64'] || Object.values(j.icon)[0]);
      return {
        name: j.name || j.id || fileName,
        version: String(j.version || ''),
        description: typeof j.description === 'string' ? j.description : '',
        authors: Array.isArray(j.authors) ? j.authors.map((a) => (typeof a === 'string' ? a : a.name)).filter(Boolean) : [],
        icon: pickIcon(zip, [iconCand, 'assets/' + (j.id || '') + '/icon.png']),
        loader: 'fabric',
      };
    } catch {}
  }

  // Quilt
  const qmj = zip.getEntry('quilt.mod.json');
  if (qmj) {
    try {
      const j = JSON.parse(qmj.getData().toString('utf8'));
      const q = (j.quilt_loader || {}).metadata || {};
      const iconCand = typeof q.icon === 'string' ? q.icon : q.icon && Object.values(q.icon)[0];
      return {
        name: q.name || j.quilt_loader?.id || fileName,
        version: String(j.quilt_loader?.version || ''),
        description: q.description || '',
        authors: [],
        icon: pickIcon(zip, [iconCand]),
        loader: 'quilt',
      };
    } catch {}
  }

  // Forge / NeoForge（新版 TOML）
  for (const p of ['META-INF/neoforge.mods.toml', 'META-INF/mods.toml']) {
    const e = zip.getEntry(p);
    if (e) {
      try {
        const t = parseToml(e.getData().toString('utf8'));
        return {
          name: t.name || fileName,
          version: t.version || '',
          description: t.description || '',
          authors: [],
          icon: pickIcon(zip, [t.icon]),
          loader: p.includes('neoforge') ? 'neoforge' : 'forge',
        };
      } catch {}
    }
  }

  // 旧版 Forge
  const mci = zip.getEntry('mcmod.info');
  if (mci) {
    try {
      const raw = JSON.parse(mci.getData().toString('utf8'));
      const j = Array.isArray(raw) ? raw[0] : (raw.modList && raw.modList[0]);
      if (j) {
        return {
          name: j.name || fileName,
          version: j.version || '',
          description: j.description || '',
          authors: j.authorList || [],
          icon: pickIcon(zip, [j.logoFile]),
          loader: 'forge',
        };
      }
    } catch {}
  }

  return null;
}

function readResourcePack(zip, fileName) {
  const meta = zip.getEntry('pack.mcmeta');
  let desc = '';
  if (meta) {
    try {
      const j = JSON.parse(meta.getData().toString('utf8'));
      desc = typeof j.pack.description === 'string' ? j.pack.description : (j.pack.description?.text || '');
    } catch {}
  }
  return {
    name: fileName.replace(/\.(zip|jar)$/i, ''),
    version: '',
    description: desc,
    authors: [],
    icon: pickIcon(zip, ['pack.png']),
    loader: '',
  };
}

function readShader(zip, fileName) {
  const has = zip.getEntries().some((e) => e.entryName.startsWith('shaders/'));
  return {
    name: fileName.replace(/\.zip$/i, ''),
    version: '',
    description: has ? '光影包' : '',
    authors: [],
    icon: pickIcon(zip, ['pack.png']),
    loader: '',
  };
}

/** 给一个文件路径返回元信息（带 mtime 缓存） */
function inspect(filePath, kind) {
  const st = fs.statSync(filePath, { throwIfNoEntry: false });
  if (!st || !st.isFile()) return null;
  const key = filePath;
  const hit = cache.get(key);
  if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.meta;

  let meta = null;
  try {
    const zip = new AdmZip(filePath);
    const named = path.basename(filePath);
    if (kind === 'mod') meta = readMod(zip, named);
    else if (kind === 'resourcepack') meta = readResourcePack(zip, named);
    else if (kind === 'shader') meta = readShader(zip, named);
  } catch {
    meta = null;
  }
  if (!meta) {
    meta = { name: path.basename(filePath).replace(/\.(zip|jar)(\.disabled)?$/i, ''), version: '', description: '', authors: [], icon: '', loader: '' };
  }
  meta.fileName = path.basename(filePath);
  cache.set(key, { mtime: st.mtimeMs, size: st.size, meta });
  return meta;
}

function clearCache() { cache.clear(); }

module.exports = { inspect, clearCache };
