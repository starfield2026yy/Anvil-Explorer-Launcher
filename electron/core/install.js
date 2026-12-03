// 原版安装：版本 JSON 解析、库/资源下载、natives 解压
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const net = require('./net');

const OS_NAME = { win32: 'windows', darwin: 'osx', linux: 'linux' }[process.platform] || 'linux';
const OS_ARCH = process.arch === 'x64' ? 'x86_64' : process.arch === 'ia32' ? 'x86' : process.arch;

function ruleAllowed(rules = [], features = {}) {
  if (!rules || rules.length === 0) return true;
  let allow = false;
  for (const r of rules) {
    let ok = true;
    if (r.os) {
      if (r.os.name && r.os.name !== OS_NAME) ok = false;
      if (r.os.arch && r.os.arch !== OS_ARCH) ok = false;
      if (r.os.version) {
        try { ok = ok && new RegExp(r.os.version).test(require('os').release()); } catch {}
      }
    }
    if (r.features) {
      for (const [k, v] of Object.entries(r.features)) {
        const actual = features[k] ?? false;
        if (actual !== v) ok = false;
      }
    }
    if (ok) allow = r.action === 'allow';
  }
  return allow;
}

/** 读取版本 JSON：优先用本地已安装的，其次联网 */
async function readVersionJson(id, officialUrl, dir) {
  if (dir) {
    const local = path.join(dir, 'versions', id, `${id}.json`);
    if (fs.existsSync(local)) {
      try { return JSON.parse(fs.readFileSync(local, 'utf8')); } catch {}
    }
  }
  return require('./versions').versionJson(id, officialUrl);
}

/** 递归合并 inheritFrom 链 */
async function collect(id, officialUrl, depth = 0, dir = null) {
  if (depth > 3) throw new Error('inheritFrom 层级过深');
  const json = await readVersionJson(id, officialUrl, dir);
  // 字段名是 inheritsFrom（带 s），之前少写一个字母，加载器 profile 从来没走到合并分支
  if (!json.inheritsFrom) return { json, chain: [json] };
  const parent = await collect(json.inheritsFrom, null, depth + 1, dir);
  const merged = { ...parent.json, ...json };
  merged.id = id;
  // 子版本自己的库全部保留，父库里同名的让给子版本
  const childLibs = json.libraries || [];
  const childNames = new Set(childLibs.map((l) => l.name).filter(Boolean));
  merged.libraries = [...(parent.json.libraries || []).filter((l) => !(l.name && childNames.has(l.name))), ...childLibs];
  // arguments 也要合，不能被子版本整体覆盖掉父版本的 --username 之类
  const pa = parent.json.arguments || {};
  const ca = json.arguments || {};
  if (parent.json.arguments || json.arguments) {
    merged.arguments = { game: [...(pa.game || []), ...(ca.game || [])], jvm: [...(pa.jvm || []), ...(ca.jvm || [])] };
    delete merged.minecraftArguments;
  } else if (!json.minecraftArguments && parent.json.minecraftArguments) {
    merged.minecraftArguments = parent.json.minecraftArguments;
  }
  // 已经合并完了，落盘的 json 不再带 inheritsFrom，避免启动时二次继承导致参数重复
  delete merged.inheritsFrom;
  merged._parents = parent.chain.map((c) => c.id);
  return { json: merged, chain: [merged, ...parent.chain] };
}

function libArtifact(lib) {
  if (lib.downloads && lib.downloads.artifact) {
    const a = lib.downloads.artifact;
    return { path: a.path, url: a.url, sha1: a.sha1, size: a.size };
  }
  if (lib.name) {
    const [group, artifact, version, classifier] = lib.name.split(':');
    const file = `${artifact}-${version}${classifier ? '-' + classifier : ''}.jar`;
    const p = `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
    return { path: p, url: (lib.url || 'https://libraries.minecraft.net/') + p, sha1: null };
  }
  return null;
}

function nativeArtifact(lib) {
  const cls = lib.natives && lib.natives[OS_NAME];
  if (!cls) return null;
  const key = cls.replace('${arch}', OS_ARCH === 'x86_64' ? '64' : '32');
  const c = lib.downloads && lib.downloads.classifiers && lib.downloads.classifiers[key];
  if (!c) return null;
  return { path: c.path || path.basename(new URL(c.url).pathname), url: c.url, sha1: c.sha1 };
}

/**
 * 下载并安装一个版本（原版）。
 * @param {object} o {id, officialUrl, dir, onProgress(p, text), onLog(text)}
 */
async function install(o) {
  const { id, officialUrl, dir, onProgress = () => {}, onLog = () => {} } = o;
  const versionDir = path.join(dir, 'versions', id);
  fs.mkdirSync(versionDir, { recursive: true });

  onLog(`正在获取 ${id} 的版本信息`);
  const { json } = await collect(id, officialUrl, 0, dir);

  const libDir = path.join(dir, 'libraries');
  const assetsDir = path.join(dir, 'assets');
  const nativesDir = path.join(versionDir, 'natives');
  fs.mkdirSync(nativesDir, { recursive: true });

  // 统计任务
  const libs = (json.libraries || []).filter((l) => ruleAllowed(l.rules, {}));
  const arts = [];
  const natives = [];
  for (const lib of libs) {
    const a = libArtifact(lib);
    if (a) arts.push(a);
    const n = nativeArtifact(lib);
    if (n) natives.push(n);
  }

  const objects = [];
  let assetIndex = null;
  if (json.assetIndex) {
    assetIndex = { id: json.assetIndex.id, url: json.assetIndex.url, sha1: json.assetIndex.sha1 };
  } else if (json.assets) {
    assetIndex = { id: json.assets, url: `https://bmclapi2.bangbang93.com/assets/${json.assets}.json`, sha1: null };
  }

  let indexJson = null;
  if (assetIndex) {
    const indexPath = path.join(assetsDir, 'indexes', `${assetIndex.id}.json`);
    await net.download([assetIndex.url], indexPath, { sha1: assetIndex.sha1 });
    indexJson = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    for (const [name, obj] of Object.entries(indexJson.objects || {})) {
      if (obj.hash) objects.push({ hash: obj.hash });
    }
  }

  const clientJar = path.join(versionDir, `${id}.jar`);
  const totalFiles = arts.length + natives.length + objects.length + 1;
  let done = 0;
  const tick = (label) => {
    done++;
    onProgress(totalFiles ? done / totalFiles : 1, label);
  };

  // 客户端 jar
  const clientUrl = json.downloads && json.downloads.client && json.downloads.client.url;
  const clientSha = json.downloads && json.downloads.client && json.downloads.client.sha1;
  onLog('正在下载客户端 jar');
  await net.download(
    [`https://bmclapi2.bangbang93.com/version/${id}/client`, ...(clientUrl ? net.mirrors(clientUrl) : [])],
    clientJar,
    { sha1: clientSha, timeout: 180000 },
  );
  tick('client.jar');

  // 库文件
  onLog(`正在下载 ${arts.length} 个依赖库`);
  await net.pool(arts, 16, async (a) => {
    const dest = path.join(libDir, a.path);
    await net.download(a.url ? net.mirrors(a.url) : [], dest, { sha1: a.sha1, size: a.size, timeout: 90000 });
    tick(a.path);
  });

  // natives
  if (natives.length) {
    onLog(`正在解压 ${natives.length} 个 natives`);
    await net.pool(natives, 8, async (n) => {
      const tmp = path.join(nativesDir, `_${n.path}`);
      await net.download(n.url ? net.mirrors(n.url) : [], tmp, { sha1: n.sha1 });
      try {
        const zip = new AdmZip(tmp);
        for (const entry of zip.getEntries()) {
          if (entry.isDirectory) continue;
          const name = path.basename(entry.entryName);
          if (/\.(dll|so|dylib|jnilib)$/i.test(name)) {
            fs.writeFileSync(path.join(nativesDir, name), entry.getData());
          }
        }
      } finally {
        try { fs.unlinkSync(tmp); } catch {}
      }
      tick(n.path);
    });
  }

  // 资源文件
  if (objects.length) {
    onLog(`正在下载 ${objects.length} 个资源文件`);
    const uniq = [...new Map(objects.map((o) => [o.hash, o])).values()];
    await net.pool(uniq, 32, async (obj) => {
      const sub = obj.hash.slice(0, 2);
      const dest = path.join(assetsDir, 'objects', sub, obj.hash);
      await net.download(
        [`https://bmclapi2.bangbang93.com/assets/${sub}/${obj.hash}`, `https://resources.download.minecraft.net/${sub}/${obj.hash}`],
        dest,
        { sha1: obj.hash, timeout: 60000 },
      );
      tick(obj.hash);
    });
  }

  // 保存合并后的 JSON，供启动使用
  fs.writeFileSync(path.join(versionDir, `${id}.json`), JSON.stringify(json, null, 2), 'utf8');
  onProgress(1, '安装完成');
  return { dir: versionDir, json, assetIndex: assetIndex ? assetIndex.id : null };
}


/** 确保 JSON 里声明的库都已下载（加载器 profile 自己带了一批库） */
async function ensureLibraries(json, dir, onProgress = () => {}) {
  const libs = (json.libraries || []).filter((l) => ruleAllowed(l.rules, {}));
  const arts = libs.map(libArtifact).filter(Boolean);
  let done = 0;
  await net.pool(arts, 16, async (a) => {
    const dest = path.join(dir, 'libraries', a.path);
    await net.download(a.url ? net.mirrors(a.url) : [], dest, { sha1: a.sha1, size: a.size, timeout: 120000 });
    done++;
    onProgress(done / (arts.length || 1), a.path);
  });
  return arts.length;
}

module.exports = { install, collect, ensureLibraries, readVersionJson, ruleAllowed, OS_NAME, OS_ARCH };
