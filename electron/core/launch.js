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
/**
 * 本机的 Java 大版本能不能跑这个需要的版本。
 * 16 及以上一律「高一点没关系」：1.17 官方 JSON 写的是 Java 16，
 * 但 Java 17 跑 1.17 完全没问题。以前这里只在 need>=17 时允许更高，
 * 于是选了内置 Java 17 也会被判不合适，转头去下 Java 16。
 * 8 / 11 这种老版本不能放宽——Java 17 跑 1.16.5 会直接崩。
 */
function javaFits(major, need) {
  const m = Number(major);
  if (!m) return false;
  if (need >= 16) return m >= need;
  return m === need;
}

async function ensureJava(required, configured, userRoot, onProgress = () => {}, onLog = () => {}, opts = {}) {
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
  // 年份式版本（25.x / 26.x）没有可靠的「正好某个版本」的说法，
  // 版本 JSON 又没写 javaVersion 时，优先用本机最新的一份（内置的 25 才排得上用场）
  const newest = opts.preferNewest
    ? [...list].filter((j) => Number(j.major) >= need).sort((a, b) => Number(b.major) - Number(a.major))[0]
    : null;
  const fit = newest
    || list.find((j) => Number(j.major) === need)
    || (need >= 16
      ? [...list].filter((j) => Number(j.major) > need).sort((a, b) => Number(a.major) - Number(b.major))[0]
      : null);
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
/**
 * 账号 → 启动用的身份参数。这里是「离线」和「正版」唯一的接缝，所以卡得很死：
 *   · 是否正版只看 account.type，不看有没有残留字段；
 *   · 正版：带真实 accessToken / xuid / clientid，userType 默认 msa；
 *   · 离线：accessToken 一律 '0'，xuid 和 clientid 一律 '0'，
 *     哪怕这个账号对象上曾经留下过正版字段也不许带出去（带出去就是拿正版身份冒充离线，
 *     或者反过来——两种都会让玩家在服务器上被踢，却看不出原因）。
 *   · 正版账号如果连 accessToken 都没有，宁可报错也不要用 '0' 硬启动。
 */
function authVars(account, userTypeOverride) {
  const isMsa = account.type === 'microsoft';
  if (isMsa) {
    const token = String(account.accessToken || '').trim();
    if (!token || token === '0') {
      throw new Error('这个正版账号没有可用的登录令牌，没法以正版身份启动。到「账号管理」重新登录一次。');
    }
    return {
      auth_player_name: account.name,
      auth_uuid: account.uuid,
      auth_access_token: token,
      auth_session: token,
      user_type: userTypeOverride || 'msa',
      clientid: account.clientId || '0',
      auth_xuid: account.xuid || '0',
    };
  }
  return {
    auth_player_name: account.name,
    auth_uuid: account.uuid,
    auth_access_token: '0',
    auth_session: '0',
    // 离线默认 legacy：客户端不会去请求微软接口。装了 authlib-injector 时由调用方传 mojang/msa，
    // 让注入器接管 profile，这条路径仍然不带任何正版凭据。
    user_type: userTypeOverride || 'legacy',
    clientid: '0',
    auth_xuid: '0',
  };
}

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

  // 版本 JSON 里有 javaVersion 就听它的；有些整合包自带的精简 JSON 没有这个字段，
  // 以前一刀切兜底成 8，26.x 就会被 Java 8 启动而直接崩。改成按版本号推。
  const javaautoCore = require('./javaauto');
  const versionHint = json.id || id;
  const jsonJava = json.javaVersion && json.javaVersion.majorVersion;
  const requiredJava = jsonJava || javaautoCore.majorFor(versionHint);
  // JSON 没写 javaVersion 的年份式版本，选 Java 时优先本机最新的那份
  const javaOpts = { preferNewest: !jsonJava && javaautoCore.isYearBased(versionHint) };
  const javaExe = await ensureJava(requiredJava, o.javaPath, o.userRoot, o.onProgress || (() => {}), onLog, javaOpts);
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
  // 1.6 及以前：资源是「按名字」读的，安装时已经摊到 assets/virtual/<index>，
  // assets_root 必须指那里，否则没声音、没语言文件。1.7+ 走哈希索引，仍指 assets/
  const legacyVirtual = path.join(assetsDir, 'virtual', assetIndex);
  const assetsRoot = ['legacy', 'pre-1.6'].includes(assetIndex) && fs.existsSync(legacyVirtual) ? legacyVirtual : assetsDir;

  // 传给游戏的 launcher 名字/版本：以前版本号写死成 0.1.0，日志和崩溃报告里对不上
  let launcherVersion = '1.0.0';
  try { launcherVersion = require(path.join(__dirname, '..', '..', 'package.json')).version || launcherVersion; } catch {}

  const vars = {
    natives_directory: nativesDir,
    launcher_name: 'AnvilExplorerLauncher',
    launcher_version: launcherVersion,
    classpath: classpath.join(cpSep),
    classpath_separator: cpSep,
    library_directory: path.join(dir, 'libraries'),
    version_name: id,
    version_type: json.type || 'release',
    game_directory: gameDir,
    assets_root: assetsRoot,
    game_assets: assetsRoot,
    assets_index_name: assetIndex,
    ...authVars(account, o.userType),
    user_properties: '{}',
    resolution_width: 1280,
    resolution_height: 720,
  };

  // 参数里的 ${xxx} 要替换掉。注意 value 有两种形态：字符串，或者数组。
  // 1.14+ 的 Windows 版就有 {"value":["-Dos.name=Windows 10","-Dos.version=10.0"]}，
  // 以前直接 s.replace 会抛 "s.replace is not a function"，整次启动就挂了。
  const fillOne = (s) => String(s).replace(/\$\{([a-zA-Z0-9_]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  const fill = (v) => (Array.isArray(v) ? v.map(fillOne) : [fillOne(v)]);
  const pushArg = (arr, v) => { for (const one of fill(v)) arr.push(one); };

  // JVM 参数
  const jvmArgs = [];
  if (json.arguments && json.arguments.jvm) {
    for (const a of json.arguments.jvm) {
      if (typeof a === 'string') pushArg(jvmArgs, a);
      else if (ruleAllowed(a.rules, {})) pushArg(jvmArgs, a.value);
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
    for (const a of json.minecraftArguments.split(' ')) pushArg(gameArgs, a);
  } else if (json.arguments && json.arguments.game) {
    for (const a of json.arguments.game) {
      if (typeof a === 'string') pushArg(gameArgs, a);
      else if (ruleAllowed(a.rules, {})) pushArg(gameArgs, a.value);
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

module.exports = { launch, javaFits, ensureJava, authVars };
