// 启动：拼参数、拼 classpath、拉起 Java 进程
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ruleAllowed, OS_NAME } = require('./install');
const javaUtil = require('./java');
const javaauto = require('./javaauto');

function libPath(dir, lib) {
  if (lib.downloads && lib.downloads.artifact) return path.join(dir, 'libraries', lib.downloads.artifact.path);
  if (lib.name) {
    const [group, artifact, version, classifier] = lib.name.split(':');
    const file = `${artifact}-${version}${classifier ? '-' + classifier : ''}.jar`;
    return path.join(dir, 'libraries', group.replace(/\./g, '/'), artifact, version, file);
  }
  return null;
}

// 版本要求的 Java 能不能用这个顶：8/11 这类老版本必须完全对上，
// 17 之后向上兼容（21 跑 17 的版本一般没问题）
function javaFits(major, need) {
  const m = Number(major);
  if (!m) return false;
  if (need >= 17) return m >= need;
  return m === need;
}

async function ensureJava(required, configured, userRoot, onProgress = () => {}, onLog = () => {}) {
  const need = Number(required) || 8;

  // 指定了路径也要验版本：拿 Java 11 去跑 1.16.5 会直接崩
  if (configured && fs.existsSync(configured)) {
    const info = await javaUtil.probe(configured);
    if (info && javaFits(info.major, need)) {
      onLog(`使用已指定的 Java ${info.major}：${configured}`);
      return configured;
    }
    onLog(`已指定的 Java（${info ? info.major : '无法识别'}）不满足这个版本需要的 Java ${need}，改用其他运行时`);
  }

  const list = await javaUtil.detect();
  const fit = list.find((j) => Number(j.major) === need)
    || (need >= 17 ? list.find((j) => Number(j.major) > need) : null);
  if (fit) return fit.path;
  if (!userRoot) throw new Error(`未找到 Java ${need}，请先在「设置 → Java 运行时」中指定`);

  // 和 FCL 一样：本地没有就自己去装一份（优先解内置包），不让用户折腾环境变量
  try {
    const bin = await javaauto.ensure({ userRoot, major: need, detected: list, onProgress, onLog });
    if (bin && fs.existsSync(bin)) return bin;
  } catch (err) {
    onLog(`自动安装 Java ${need} 失败：${err.message}`);
    throw new Error(`自动安装 Java ${need} 失败：${err.message}`);
  }
  throw new Error(`自动安装 Java ${need} 后仍没找到 java 可执行文件`);
}

/**
 * 启动游戏
 * @param {object} o {
 *   id, dir, javaPath, maxMemory, account {name, uuid, type, accessToken}, extraJvmArgs, extraGameArgs, jvmFromSkin
 * }
 */
async function launch(o) {
  const { id, dir, maxMemory = 4096, account, extraJvmArgs = [], extraGameArgs = [], jvmFromSkin = [], onLog = () => {} } = o;
  const versionDir = path.join(dir, 'versions', id);
  const jsonPath = path.join(versionDir, `${id}.json`);
  if (!fs.existsSync(jsonPath)) throw new Error(`实例 ${id} 尚未安装完整`);
  let json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  // 带 inheritsFrom 的版本（部分整合包/加载器）把父版本 json 合并进来再启动
  if (json.inheritsFrom) {
    const parentPath = path.join(dir, 'versions', json.inheritsFrom, `${json.inheritsFrom}.json`);
    if (fs.existsSync(parentPath)) {
      const parent = JSON.parse(fs.readFileSync(parentPath, 'utf8'));
      // 子版本（Fabric/Quilt/Forge 的 profile）自己的库必须全部保留，
      // 只把父版本里同名的那几份换掉；之前写反了会把加载器的库全丢，
      // 结果就是 ClassNotFoundException: ...KnotClient
      const childLibs = json.libraries || [];
      const childNames = new Set(childLibs.map((l) => l.name).filter(Boolean));
      json = {
        ...parent,
        ...json,
        id,
        libraries: [...(parent.libraries || []).filter((l) => !(l.name && childNames.has(l.name))), ...childLibs],
        arguments: {
          game: [...((parent.arguments && parent.arguments.game) || []), ...((json.arguments && json.arguments.game) || [])],
          jvm: [...((parent.arguments && parent.arguments.jvm) || []), ...((json.arguments && json.arguments.jvm) || [])],
        },
        assetIndex: json.assetIndex || parent.assetIndex,
        assets: json.assets || parent.assets,
        mainClass: json.mainClass || parent.mainClass,
        javaVersion: json.javaVersion || parent.javaVersion,
      };
    }
  }

  const requiredJava = (json.javaVersion && json.javaVersion.majorVersion) || 8;
  const javaExe = await ensureJava(requiredJava, o.javaPath, o.userRoot, o.onProgress || (() => {}), onLog);
  onLog(`使用 Java：${javaExe}`);

  const libs = (json.libraries || []).filter((l) => ruleAllowed(l.rules, {}));
  const selfJar = path.join(versionDir, `${id}.jar`);
  const classpath = [...libs.map((l) => libPath(dir, l)).filter(Boolean)];
  // 缺库是最常见的“点了没反应”：提前报出来，别让 java 静默退出
  const missing = classpath.filter((p) => !fs.existsSync(p));
  if (missing.length) {
    throw new Error(`实例缺少 ${missing.length} 个运行库，安装不完整：\n` + missing.slice(0, 5).map((p) => path.basename(p)).join('\n'));
  }
  // Forge / NeoForge / Fabric 这类版本没有独立的 {id}.jar，缺了就跳过
  if (fs.existsSync(selfJar)) classpath.push(selfJar);
  if (!classpath.length) throw new Error('实例缺少可用的 jar，可能安装不完整');
  const cpSep = process.platform === 'win32' ? ';' : ':';

  const nativesDir = path.join(versionDir, 'natives');
  // 1.13+ 必须有 LWJGL 本地库；目录空了就从 libraries 里的 natives 包补解一次
  const nativesEmpty = !fs.existsSync(nativesDir) || fs.readdirSync(nativesDir).length === 0;
  if (nativesEmpty) {
    fs.mkdirSync(nativesDir, { recursive: true });
    try {
      const AdmZip = require('adm-zip');
      for (const lib of libs) {
        const cls = lib.natives && lib.natives[OS_NAME];
        if (!cls) continue;
        const art = lib.downloads && lib.downloads.classifiers && lib.downloads.classifiers[cls];
        if (!art) continue;
        const jar = path.join(dir, 'libraries', art.path);
        if (!fs.existsSync(jar)) continue;
        const zip = new AdmZip(jar);
        for (const entry of zip.getEntries()) {
          if (entry.isDirectory) continue;
          if (/^META-INF/.test(entry.entryName)) continue;
          if (!/\.(dll|so|dylib|jnilib)$/.test(entry.entryName)) continue;
          fs.writeFileSync(path.join(nativesDir, path.basename(entry.entryName)), entry.getData());
        }
      }
    } catch (e) {
      onLog('解压 natives 失败：' + e.message);
    }
  }
  const gameDir = o.gameDirectory || dir;
  const assetsDir = path.join(dir, 'assets');
  const assetIndex = (json.assetIndex && json.assetIndex.id) || json.assets || 'legacy';

  const vars = {
    natives_directory: nativesDir,
    launcher_name: 'AnvilExplorerLauncher',
    launcher_version: '0.1.0',
    classpath: classpath.join(cpSep),
    classpath_separator: cpSep,
    library_directory: path.join(dir, 'libraries'),
    version_name: id,
    version_type: json.type || 'release',
    game_directory: gameDir,
    assets_root: assetsDir,
    game_assets: assetsDir,
    assets_index_name: assetIndex,
    auth_player_name: account.name,
    auth_uuid: account.uuid,
    auth_access_token: account.accessToken || '0',
    auth_session: account.accessToken || '0',
    // 离线账号默认 mojang：legacy 类型下客户端不走标准 profile 拉取。
    // 装了 authlib-injector 时由调用方传 msa，与 FCL 的做法一致
    user_type: o.userType || (account.type === 'microsoft' ? 'msa' : 'mojang'),
    user_properties: '{}',
    clientid: '0',
    auth_xuid: '0',
    resolution_width: 1280,
    resolution_height: 720,
  };

  const fill = (s) => s.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

  // JVM 参数
  const jvmArgs = [];
  if (json.arguments && json.arguments.jvm) {
    for (const a of json.arguments.jvm) {
      if (typeof a === 'string') jvmArgs.push(fill(a));
      else if (ruleAllowed(a.rules, {})) jvmArgs.push(fill(a.value));
    }
  } else {
    jvmArgs.push(`-Djava.library.path=${nativesDir}`, '-cp', classpath.join(cpSep));
  }
  if (!jvmArgs.some((a) => a.startsWith('-Xmx'))) jvmArgs.push(`-Xmx${maxMemory}M`);
  jvmArgs.push('-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8');
  for (const a of [...jvmFromSkin, ...extraJvmArgs]) if (a) jvmArgs.push(a);

  // 游戏参数
  const gameArgs = [];
  if (json.minecraftArguments) {
    for (const a of json.minecraftArguments.split(' ')) gameArgs.push(fill(a));
  } else if (json.arguments && json.arguments.game) {
    for (const a of json.arguments.game) {
      if (typeof a === 'string') gameArgs.push(fill(a));
      else if (ruleAllowed(a.rules, {})) gameArgs.push(fill(a.value));
    }
  }
  for (const a of extraGameArgs) gameArgs.push(a);

  const args = [...jvmArgs, json.mainClass, ...gameArgs];
  onLog(`正在启动 ${id}`);

  // 日志重定向：把 %APPDATA% 情况交给游戏自身，这里只透传
  const recent = [];
  const tail = () => recent.slice(-40).join('\n');
  const record = (line) => {
    const t = String(line).trimEnd();
    if (!t) return;
    recent.push(t);
    if (recent.length > 200) recent.shift();
    onLog(t);
  };

  const child = spawn(javaExe, args, {
    cwd: gameDir,
    detached: false,
    windowsHide: false,
    env: { ...process.env },
  });

  child.stdout.on('data', (d) => record(d.toString()));
  child.stderr.on('data', (d) => record(d.toString()));
  child.on('error', (e) => record('启动失败：' + e.message));

  onLog(`Java 进程已启动（pid ${child.pid}）`);
  return { pid: child.pid, process: child, args, tail, java: javaExe };
}

module.exports = { launch };
