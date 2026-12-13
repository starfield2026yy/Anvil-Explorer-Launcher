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
  const { id, officialUrl, dir, onProgress = () => {}, onLog = () => {}, signal = null } = o;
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
    // 资源索引也要给镜像：只有官方地址时，某些网络下会直接超时/404
    await net.download(
      [...net.mirrors(assetIndex.url), `https://bmclapi2.bangbang93.com/assets/${assetIndex.id}.json`, assetIndex.url].filter(Boolean),
      indexPath,
      { sha1: assetIndex.sha1, timeout: 60000, signal },
    );
    indexJson = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    for (const [name, obj] of Object.entries(indexJson.objects || {})) {
      if (obj.hash) objects.push({ hash: obj.hash, size: Number(obj.size) || 0 });
    }
  }

  const clientJar = path.join(versionDir, `${id}.jar`);
  const totalFiles = arts.length + natives.length + objects.length + 1;
  let done = 0;
  const tick = (label) => {
    done++;
    onProgress(totalFiles ? done / totalFiles : 1, label);
  };

  // 一次性把 assets/objects 的 256 个子目录建好，别让每个文件都去走一遍 stat
  if (objects.length) {
    const subs = new Set(objects.map((o) => o.hash.slice(0, 2)));
    for (const sub of subs) {
      try { net.ensureDir(path.join(assetsDir, 'objects', sub)); } catch {}
    }
    onLog(`资源文件 ${objects.length} 个，约 ${(objects.reduce((a, o) => a + o.size, 0) / 1048576).toFixed(0)} MB`);
  }

  // 先探一次源：两个资源源都连不上就别硬撑，直接报错让用户换网/挂代理，
  // 而不是几千个文件挨个超时、二十分钟才走 5%
  if (objects.length) {
    const a = objects[0];
    const probeUrl = `assets/${a.hash.slice(0, 2)}/${a.hash}`;
    let bmclOk = false, mojOk = false;
    const t = 4000;
    const tryOne = async (u) => {
      try {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), t);
        // 只问"这个源回不回话"：302 就算活着，别跟着跳到下载节点去，否则会白等
        const res = await fetch(u, { signal: ac.signal, redirect: 'manual' });
        clearTimeout(timer);
        try { res.body && res.body.cancel && res.body.cancel(); } catch {}
        return res.ok || res.status === 302 || res.status === 301 || res.status === 403;
      } catch { return false; }
    };
    const check = async () => Promise.all([
      tryOne('https://bmclapi2.bangbang93.com/' + probeUrl),
      tryOne('https://resources.download.minecraft.net/' + probeUrl),
    ]);
    [bmclOk, mojOk] = await check();
    if (!bmclOk && !mojOk) {
      // 再换一个文件试一次，避免正好赶上节点抽风就判死刑
      const b = objects[1] || a;
      const u2 = `assets/${b.hash.slice(0, 2)}/${b.hash}`;
      [bmclOk, mojOk] = await Promise.all([
        tryOne('https://bmclapi2.bangbang93.com/' + u2),
        tryOne('https://resources.download.minecraft.net/' + u2),
      ]);
    }
    if (!bmclOk && !mojOk) {
      throw new Error('资源下载源连不上（bmclapi2.bangbang93.com 和 resources.download.minecraft.net 都超时）。' +
        '这不是包的问题：换一下网络、或者把系统代理打开再试一次。已经下好的东西不会白下，再点安装会接着下。');
    }
    onLog(`资源源：bmclapi ${bmclOk ? '可用' : '不可用'}，官方 ${mojOk ? '可用' : '不可用'}`);
  }

  // 客户端 jar
  const clientUrl = json.downloads && json.downloads.client && json.downloads.client.url;
  const clientSha = json.downloads && json.downloads.client && json.downloads.client.sha1;
  onLog('正在下载客户端 jar');
  await net.download(
    [`https://bmclapi2.bangbang93.com/version/${id}/client`, ...(clientUrl ? net.mirrors(clientUrl) : [])],
    clientJar,
    { sha1: clientSha, timeout: 180000, signal },
  );
  tick('client.jar');

  // 单个文件失败不再炸掉整次安装：记下来，装完统一说
  const failed = [];
  const soft = async (label, fn) => {
    try { await fn(); } catch (e) {
      if (signal && signal.aborted) throw e;
      failed.push(`${label}：${(e && e.message) || e}`);
      onLog(`跳过 ${label}（${(e && e.message || '').slice(0, 60)}）`);
    }
  };

  // 库文件
  onLog(`正在下载 ${arts.length} 个依赖库`);
  await net.pool(arts, 12, async (a) => {
    const dest = path.join(libDir, a.path);
    await soft(a.path, () => net.download(a.url ? net.mirrors(a.url) : [], dest, { sha1: a.sha1, size: a.size, trustSize: true, timeout: 90000, signal }));
    tick(a.path);
  }, signal);

  // natives
  if (natives.length) {
    onLog(`正在解压 ${natives.length} 个 natives`);
    await net.pool(natives, 8, async (n) => {
      const tmp = path.join(nativesDir, `_${n.path}`);
      await net.download(n.url ? net.mirrors(n.url) : [], tmp, { sha1: n.sha1, signal });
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
    }, signal);
  }

  // 资源文件
  if (objects.length) {
    onLog(`正在下载 ${objects.length} 个资源文件`);
    const uniq = [...new Map(objects.map((o) => [o.hash, o])).values()];
    // 32 路并发在 Windows 上会跟杀软抢同一批新目录，降到 8 反而更快更稳
    const t0 = Date.now();
    let bytesDone = 0;
    let assetDone = 0;
    const totalMb = Math.round(uniq.reduce((a, o) => a + (o.size || 0), 0) / 1048576);
    await net.pool(uniq, 40, async (obj) => {
      const sub = obj.hash.slice(0, 2);
      const dest = path.join(assetsDir, 'objects', sub, obj.hash);
      await soft(`assets/${sub}/${obj.hash.slice(0, 8)}`, () => net.download(
        [`https://bmclapi2.bangbang93.com/assets/${sub}/${obj.hash}`, `https://resources.download.minecraft.net/${sub}/${obj.hash}`],
        dest,
        { sha1: obj.hash, size: obj.size, trustSize: true, timeout: 30000, signal },
      ));
      bytesDone += obj.size || 0;
      assetDone += 1;
      const sec = (Date.now() - t0) / 1000;
      const speed = sec > 1 ? bytesDone / sec / 1048576 : 0;
      tick(`资源 ${assetDone}/${uniq.length} · ${(bytesDone / 1048576).toFixed(0)}/${totalMb} MB${speed ? ` · ${speed.toFixed(1)} MB/s` : ''}`);
    }, signal);
  }

  // 1.6 及以前用的是「按名字」的资源索引（legacy / pre-1.6），游戏不会去 objects 里按哈希找，
  // 而是直接在 assetsRoot 下按 sound/xxx.ogg、lang/zh_CN.lang 这种路径读。
  // 所以要把 objects 摊成 assets/virtual/<index>/<原名>，启动时 assets_root 指这个目录。
  if (indexJson && assetIndex && LEGACY_ASSET_INDEXES.has(assetIndex.id)) {
    const n = expandLegacyAssets(assetsDir, assetIndex.id, indexJson);
    onLog(`远古版资源已展开到 assets/virtual/${assetIndex.id}（${n} 个文件）`);
  }

  if (failed.length) onLog(`有 ${failed.length} 个文件没下下来，游戏仍可启动，缺的声音/贴图会显示为默认值`);

  if (signal && signal.aborted) throw new Error('已取消');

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

const LEGACY_ASSET_INDEXES = new Set(['legacy', 'pre-1.6']);


/**
 * 1.6 及以前的资源索引是「按名字」的：游戏读 <assetsRoot>/sound/xxx.ogg、lang/zh_CN.lang，
 * 不会去 objects/<hash 前缀>/<hash> 里找。所以要把 objects 摊成原名，
 * 落到 assets/virtual/<indexId>/。objects 和 virtual 在同一个盘，优先硬链接省空间。
 */
function expandLegacyAssets(assetsDir, indexId, indexJson) {
  const vdir = path.join(assetsDir, 'virtual', indexId);
  fs.mkdirSync(vdir, { recursive: true });
  let linked = 0;
  for (const [name, obj] of Object.entries(indexJson.objects || {})) {
    if (!obj || !obj.hash) continue;
    const src = path.join(assetsDir, 'objects', obj.hash.slice(0, 2), obj.hash);
    const dst = path.join(vdir, name);
    if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
    try {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      try { fs.linkSync(src, dst); } catch { fs.copyFileSync(src, dst); }
      linked++;
    } catch {}
  }
  return linked;
}

module.exports = { install, collect, ensureLibraries, readVersionJson, ruleAllowed, LEGACY_ASSET_INDEXES, expandLegacyAssets, OS_NAME, OS_ARCH };
